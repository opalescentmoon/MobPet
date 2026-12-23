/**
 * The real Hono app (validation, classifier, prompt builder, safety metadata,
 * error handling) with a FAKE AI in place of Gemma. Used by the Flutter
 * integration tests, and handy for UI work without an API key.
 *
 *   npm run dev:fake            # http://localhost:3001
 *
 * The fake reply reports which safety layers reached the "model" and echoes
 * the exact user message it received, so a client can check both.
 * Special messages:
 *   __fake_ai_error__    -> the AI fails (502)
 *   __fake_ai_timeout__  -> the AI times out (504)
 * Combine with a risk phrase (e.g. "I want to die __fake_ai_timeout__") to get
 * the supportFallback error body.
 */
import { serve } from '@hono/node-server';

import { createApp } from '../../src/app.js';
import { AIServiceError, type AIService } from '../../src/services/ai/ai.service.js';
import { PlaceholderMessageClassifier } from '../../src/services/message-classifier.service.js';
import { testAccounts } from './account-app.js';

const fakeAI: AIService = {
  async generateReply(context) {
    if (context.userMessage.includes('__fake_ai_error__')) throw new AIServiceError('provider', 'fake failure');
    if (context.userMessage.includes('__fake_ai_timeout__')) throw new AIServiceError('timeout', 'fake timeout');
    const layers = [
      context.systemInstruction.includes('SAFETY BEHAVIOR (overrides') ? 'safety' : null,
      context.systemInstruction.includes('CONTENT SAFETY (overrides') ? 'content' : null,
    ].filter(Boolean);
    return `[fake reply | layers=${layers.join(',') || 'none'} | history=${context.history.length}] ${context.userMessage}`;
  },
};

const port = Number(process.env.PORT ?? 3001);
const { accounts, token } = await testAccounts({
  name: 'Mochi',
  personality: 'Playful, affectionate and a little dramatic.',
  userNickname: 'Bun',
});
const app = createApp({
  ai: fakeAI,
  classifier: new PlaceholderMessageClassifier(),
  historyLimit: 20,
  classifierTimeoutMs: 3000,
  crisisDefaultLocale: 'id',
  includeUnverifiedCrisisContacts: true,
  accounts,
  ...(process.env.CHAT_RATE_LIMIT_MAX ? { chatRateLimit: { maxRequests: Number(process.env.CHAT_RATE_LIMIT_MAX) } } : {}),
});

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`FAKE-AI server on http://localhost:${info.port} (no Gemma calls)`);
  console.log(`  OpenAPI docs:     http://localhost:${info.port}/docs (spec: /openapi.json)`);
  console.log(`  Demo Bearer:      ${token}`);
});
