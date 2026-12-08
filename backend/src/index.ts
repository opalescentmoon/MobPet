import 'dotenv/config';

import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { listUnverifiedContacts } from './config/crisis-contacts.js';
import { loadConfig } from './config/env.js';
import { GemmaService } from './services/ai/gemma.service.js';
import { PlaceholderMessageClassifier } from './services/message-classifier.service.js';

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error((error as Error).message);
  console.error('Copy .env.example to .env and fill in the values.');
  process.exit(1);
}

const unverified = listUnverifiedContacts();
if (unverified.length) {
  console.warn(
    `WARNING: unverified crisis contacts: ${unverified.join(', ')}. ` +
      (config.CRISIS_INCLUDE_UNVERIFIED_CONTACTS
        ? 'They ARE being sent (CRISIS_INCLUDE_UNVERIFIED_CONTACTS=true). Do not use this setting in production.'
        : 'They are withheld until verified (set CRISIS_INCLUDE_UNVERIFIED_CONTACTS=true for development).'),
  );
}
console.warn('WARNING: using the PLACEHOLDER message classifier. It is not production moderation.');

const logger = {
  info: (event: string, data: Record<string, unknown>) =>
    console.log(new Date().toISOString(), event, JSON.stringify(data)),
};

const app = createApp({
  ai: new GemmaService({
    apiKey: config.GEMMA_API_KEY,
    model: config.GEMMA_MODEL,
    timeoutMs: config.AI_TIMEOUT_MS,
    attemptTimeoutMs: config.AI_ATTEMPT_TIMEOUT_MS,
    maxAttempts: config.AI_MAX_ATTEMPTS,
    retryBaseDelayMs: config.AI_RETRY_BASE_DELAY_MS,
    temperature: config.AI_TEMPERATURE,
    maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
    systemInstructionMode: config.GEMMA_SYSTEM_INSTRUCTION_MODE,
    logger,
  }),
  classifier: new PlaceholderMessageClassifier(),
  historyLimit: config.HISTORY_LIMIT,
  classifierTimeoutMs: config.CLASSIFIER_TIMEOUT_MS,
  crisisDefaultLocale: config.CRISIS_DEFAULT_LOCALE,
  includeUnverifiedCrisisContacts: config.CRISIS_INCLUDE_UNVERIFIED_CONTACTS,
  logger,
});

serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  console.log(`Server is running on http://localhost:${info.port} (model: ${config.GEMMA_MODEL})`);
});
