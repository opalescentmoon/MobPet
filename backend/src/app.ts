import { Scalar } from '@scalar/hono-api-reference';
import { Hono } from 'hono';
import { describeRoute, openAPIRouteHandler, resolver } from 'hono-openapi';

import { bodySizeLimit, DEFAULT_MAX_BODY_BYTES } from './middleware/body-limit.js';
import { createErrorHandler, errorBody } from './middleware/error-handler.js';
import { DEFAULT_CHAT_RATE_LIMIT, SlidingWindowRateLimiter } from './middleware/rate-limit.js';
import { createAccountRoutes } from './routes/account.routes.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createChatRoutes } from './routes/chat.routes.js';
import { createMeRoutes } from './routes/me.routes.js';
import { HealthResponseSchema } from './schemas/openapi.schemas.js';
import type { AIService } from './services/ai/ai.service.js';
import type { AuthService } from './services/auth/auth.service.js';
import { IdempotencyStore } from './services/idempotency.service.js';
import type { ProfileService } from './services/profile.service.js';
import { CharacterPromptBuilder } from './services/character-prompt-builder.service.js';
import { ChatService, type ChatLogger } from './services/chat.service.js';
import { FailSafeClassifier } from './services/message-classifier.service.js';
import type { AppEnv } from './types/app.types.js';
import type { MessageClassifier } from './types/filter.types.js';

export interface AppDependencies {
  ai: AIService;
  classifier: MessageClassifier;
  historyLimit: number;
  classifierTimeoutMs: number;
  crisisDefaultLocale: string;
  /** Development only: allow contacts not yet marked verified. */
  includeUnverifiedCrisisContacts: boolean;
  logger?: ChatLogger;
  /**
   * Optional database readiness probe (see checkDb in prisma/db.ts). Absent
   * when DATABASE_URL is not configured; /health then reports
   * "not_configured". The chat endpoint does not use the database yet.
   */
  database?: { isReady(): Promise<boolean> };
  /**
   * Accounts, Bot Profile, User Settings and authenticated chat (all need the
   * database). Absent without DATABASE_URL: /api/auth, /api/me, /api/account
   * and /api/chat answer 503 SERVICE_UNAVAILABLE.
   */
  accounts?: { auth: AuthService; profile: ProfileService };
  /** Maximum HTTP request body size in bytes (defaults to 1 MiB). */
  maxBodyBytes?: number;
  /** Per-user rate limit for POST /api/chat (defaults to 5 requests per minute). */
  chatRateLimit?: { maxRequests?: number; windowMs?: number; now?: () => number };
}

const DATABASE_PROBE_TIMEOUT_MS = 1_500;

/** Never lets a hung database hold up /health: a slow answer counts as down. */
async function probeDatabase(database: { isReady(): Promise<boolean> }): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), DATABASE_PROBE_TIMEOUT_MS);
  });
  try {
    return (await Promise.race([database.isReady().catch(() => false), timeout])) ? 'up' : 'down';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Builds the Hono app from its dependencies. Kept separate from the server
 * entry point so tests can inject fake AI services and classifiers.
 */
export function createApp(deps: AppDependencies) {
  const logger = deps.logger ?? { info: () => {} };

  const classifier = new FailSafeClassifier(deps.classifier, deps.classifierTimeoutMs, (error) =>
    console.warn('Classifier failed; using conservative fallback:', error instanceof Error ? error.message : error),
  );
  const chatService = new ChatService(
    classifier,
    new CharacterPromptBuilder(deps.historyLimit),
    deps.ai,
    { defaultLocale: deps.crisisDefaultLocale, includeUnverified: deps.includeUnverifiedCrisisContacts },
    logger,
  );

  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    c.set('requestId', crypto.randomUUID());
    const requestId = c.get('requestId');
    const clientRequestId = c.req.header('Idempotency-Key');
    const started = Date.now();
    logger.info('http.received', {
      requestId,
      clientRequestId,
      method: c.req.method,
      path: c.req.path,
      contentLength: c.req.header('content-length'),
    });
    // Fires if the caller (Flutter, a proxy) hangs up before we answered.
    c.req.raw.signal.addEventListener('abort', () =>
      logger.info('http.client_disconnected', { requestId, clientRequestId, afterMs: Date.now() - started }),
    );
    await next();
    c.header('X-Request-Id', requestId);
    logger.info('http.sent', { requestId, clientRequestId, status: c.res.status, ms: Date.now() - started });
  });

  app.use('*', bodySizeLimit(deps.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES));

  const startedAt = Date.now();
  const chatRateLimiter = new SlidingWindowRateLimiter({
    maxRequests: deps.chatRateLimit?.maxRequests ?? DEFAULT_CHAT_RATE_LIMIT.maxRequests,
    windowMs: deps.chatRateLimit?.windowMs ?? DEFAULT_CHAT_RATE_LIMIT.windowMs,
    now: deps.chatRateLimit?.now,
  });
  // Liveness: always 200 while the process is up, so the app's connectivity
  // check does not depend on the database. `database` is informational.
  app.route('/api/chat', createChatRoutes(chatService, new IdempotencyStore(), deps.accounts, chatRateLimiter));

  // Always mounted, so /docs lists them; without a database they answer 503.
  app.route('/api/auth', createAuthRoutes(deps.accounts?.auth));
  app.route('/api/me', createMeRoutes(deps.accounts?.auth, deps.accounts?.profile));
  app.route('/api/account', createAccountRoutes(deps.accounts?.auth));
  app.get(
    '/health',
    describeRoute({
      operationId: 'getHealth',
      tags: ['System'],
      summary: 'Health check',
      description:
        'Liveness probe that always returns HTTP 200 while the process is running. Reports process uptime and optional PostgreSQL database readiness (1.5 s probe timeout).',
      responses: {
        200: {
          description: 'Service is running.',
          headers: {
            'X-Request-Id': {
              description: 'Server-generated request correlation UUID matching server logs.',
              schema: { type: 'string', format: 'uuid' },
            },
          },
          content: {
            'application/json': {
              schema: resolver(HealthResponseSchema),
            },
          },
        },
      },
    }),
    async (c) => {
      const database = deps.database ? await probeDatabase(deps.database) : 'not_configured';
      return c.json({ ok: true, service: 'mobpet-backend', uptimeS: Math.round((Date.now() - startedAt) / 1000), database });
    },
  );

  app.get(
    '/openapi.json',
    openAPIRouteHandler(app, {
      documentation: {
        info: {
          title: 'MobPet Backend API',
          version: '1.0.0',
          description:
            'HTTP API for the MobPet AI companion backend. Handles message safety classification, character prompt assembly, Gemini reply generation, crisis resource metadata, and idempotent retry handling.',
        },
        tags: [
          { name: 'Chat', description: 'Companion chat generation and structured safety metadata.' },
          { name: 'Account', description: 'Register, sign in and out, change email or password, delete the account.' },
          { name: 'Profile & Settings', description: 'Bot Profile, User Settings and push notification tokens.' },
          { name: 'System', description: 'Service liveness and readiness endpoints.' },
        ],
        components: {
          securitySchemes: {
            bearerAuth: {
              type: 'http',
              scheme: 'bearer',
              description: 'The session token from register, sign-in or a password change.',
            },
          },
        },
      },
      exclude: ['/openapi.json', '/docs'],
    }),
  );

  app.get(
    '/docs',
    Scalar({
      url: '/openapi.json',
      pageTitle: 'MobPet Backend API Docs',
    }),
  );

  app.notFound((c) => c.json(errorBody('NOT_FOUND', 'Not found.'), 404));
  app.onError(createErrorHandler());

  return app;
}
