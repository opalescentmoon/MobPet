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
    await next();
    c.header('X-Request-Id', c.get('requestId'));
  });

  app.get('/health', (c) => c.json({ ok: true }));
  app.route('/api/chat', createChatRoutes(chatService));

  app.notFound((c) => c.json(errorBody('NOT_FOUND', 'Not found.'), 404));
  app.onError(createErrorHandler());

  return app;
}
