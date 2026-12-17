import { Hono } from 'hono';

import { createErrorHandler, errorBody } from './middleware/error-handler.js';
import { createChatRoutes } from './routes/chat.routes.js';
import type { AIService } from './services/ai/ai.service.js';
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

  const startedAt = Date.now();
  // Liveness: always 200 while the process is up, so the app's connectivity
  // check does not depend on the database. `database` is informational.
  app.get('/health', async (c) => {
    const database = deps.database ? await probeDatabase(deps.database) : 'not_configured';
    return c.json({ ok: true, service: 'mobpet-backend', uptimeS: Math.round((Date.now() - startedAt) / 1000), database });
  });
  app.route('/api/chat', createChatRoutes(chatService));

  app.notFound((c) => c.json(errorBody('NOT_FOUND', 'Not found.'), 404));
  app.onError(createErrorHandler());

  return app;
}
