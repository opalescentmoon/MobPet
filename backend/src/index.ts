import 'dotenv/config';

import { networkInterfaces } from 'node:os';

import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { listUnverifiedContacts } from './config/crisis-contacts.js';
import { ignoredLegacyVariables, loadConfig } from './config/env.js';
import { GemmaService } from './services/ai/gemma.service.js';
import { checkDb, closeDb, getDb, hasDatabaseUrl } from './prisma/db.js';
import { PlaceholderMessageClassifier } from './services/message-classifier.service.js';

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error((error as Error).message);
  console.error('Copy .env.example to .env and fill in the values.');
  process.exit(1);
}

for (const name of ignoredLegacyVariables()) {
  console.warn(`WARNING: ${name} is no longer read. Set GEMINI_MODEL instead (using ${config.GEMINI_MODEL}).`);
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

// The database is optional for now: /api/chat is anonymous and keeps its own
// in-memory idempotency store. When DATABASE_URL is set the pool is created
// (lazily connecting) and /health reports whether it answers.
const database = hasDatabaseUrl()
  ? (() => {
      const db = getDb();
      return { isReady: () => checkDb(db) };
    })()
  : undefined;
if (!database) console.log('DATABASE_URL is not set: running without a database.');

const app = createApp({
  database,
  ai: new GemmaService({
    apiKey: config.GEMINI_API_KEY,
    model: config.GEMINI_MODEL,
    timeoutMs: config.AI_TIMEOUT_MS,
    attemptTimeoutMs: config.AI_ATTEMPT_TIMEOUT_MS,
    maxAttempts: config.AI_MAX_ATTEMPTS,
    retryBaseDelayMs: config.AI_RETRY_BASE_DELAY_MS,
    temperature: config.AI_TEMPERATURE,
    maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
    systemInstructionMode: config.GEMINI_SYSTEM_INSTRUCTION_MODE,
    logger,
  }),
  classifier: new PlaceholderMessageClassifier(),
  historyLimit: config.HISTORY_LIMIT,
  classifierTimeoutMs: config.CLASSIFIER_TIMEOUT_MS,
  crisisDefaultLocale: config.CRISIS_DEFAULT_LOCALE,
  includeUnverifiedCrisisContacts: config.CRISIS_INCLUDE_UNVERIFIED_CONTACTS,
  logger,
});

const server = serve({ fetch: app.fetch, port: config.PORT, hostname: config.HOST }, (info) => {
  console.log(`Server is running on http://${config.HOST}:${info.port} (model: ${config.GEMINI_MODEL})`);
  console.log(`  health:           curl http://127.0.0.1:${info.port}/health`);
  console.log(`  OpenAPI docs:     http://127.0.0.1:${info.port}/docs (spec: /openapi.json)`);
  console.log(`  Android emulator: --dart-define=CHAT_API_BASE_URL=http://10.0.2.2:${info.port}`);
  if (config.HOST === '0.0.0.0' || config.HOST === '::') {
    const lan = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && a.family === 'IPv4' && !a.internal)
      .map((a) => `http://${a!.address}:${info.port}`);
    console.log(`  physical device (same Wi-Fi): ${lan.join(', ') || '(no LAN address found)'}`);
    console.warn('  WARNING: listening on all interfaces. Use only on a trusted network.');
  } else {
    console.log('  physical device: not reachable (HOST is loopback). Set HOST=0.0.0.0 on a trusted LAN.');
  }
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received: shutting down.`);
  server.close(() => {
    closeDb()
      .catch((error) => console.warn('Closing the database failed:', error instanceof Error ? error.message : error))
      .finally(() => process.exit(0));
  });
  // In-flight chat calls can take up to the AI deadline; do not hang forever.
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.PORT} on ${config.HOST} is already in use. Stop the other process or set PORT.`);
  } else {
    console.error(`Server failed to start: ${error.code ?? ''} ${error.message}`);
  }
  process.exit(1);
});
