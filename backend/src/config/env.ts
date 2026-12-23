import { z } from 'zod';

const EnvSchema = z.object({
  /** Gemini API key (Google AI Studio). `GEMMA_API_KEY` is accepted as a legacy alias. */
  GEMINI_API_KEY: z.string().min(1, 'GEMINI_API_KEY is required'),
  /**
   * Model id on the Gemini API. The legacy GEMMA_MODEL is deliberately NOT
   * read: gemma-4-* models answered 503 "high demand" or hung on most calls,
   * while gemini-3.5-flash-lite answers in ~1s.
   */
  GEMINI_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
  /**
   * `native`: send instructions through the API's systemInstruction field.
   * `inline`: send them as a separate text part in the final user turn,
   * for models that reject systemInstruction.
   */
  GEMINI_SYSTEM_INSTRUCTION_MODE: z.enum(['native', 'inline']).default('native'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  /** Overall deadline for one reply, across attempts. */
  AI_ATTEMPT_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /** Gemma tries per reply (first try included) for 429/5xx/hung calls. */
  AI_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  AI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).default(500),
  AI_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.9),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(500),
  CLASSIFIER_TIMEOUT_MS: z.coerce.number().int().positive().default(3_000),
  /** Most recent turns forwarded to the model. */
  HISTORY_LIMIT: z.coerce.number().int().min(0).max(100).default(20),
  CRISIS_DEFAULT_LOCALE: z.string().min(2).default('id'),
  /**
   * Development only. Unverified crisis contacts are withheld unless this is
   * "true". Keep it unset/false in production until contacts are verified.
   */
  CRISIS_INCLUDE_UNVERIFIED_CONTACTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  PORT: z.coerce.number().int().positive().default(3000),
  /**
   * Interface to listen on. 127.0.0.1 (default) is enough for the Android
   * emulator, whose 10.0.2.2 maps to the host's loopback. Use 0.0.0.0 only
   * to test from a physical device on a trusted LAN.
   */
  HOST: z.string().min(1).default('127.0.0.1'),
  /** How long a sign-in lasts before the app must sign in again. */
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /**
   * Push notifications (Firebase Cloud Messaging). Give the service account
   * key as a file path or as inline JSON (one of them). Without either, push
   * is disabled and the inactivity job sends nothing.
   */
  FCM_SERVICE_ACCOUNT_FILE: z.string().min(1).optional(),
  FCM_SERVICE_ACCOUNT_JSON: z.string().min(1).optional(),
  /** How often the 3-day inactivity job looks for quiet users. */
  INACTIVITY_CHECK_INTERVAL_MS: z.coerce.number().int().min(60_000).default(15 * 60_000),
  /** Maximum HTTP request body size in bytes (default: 1 MiB). */
  MAX_BODY_BYTES: z.coerce.number().int().positive().default(1024 * 1024),
  /** Maximum POST /api/chat requests allowed per user per rate-limit window. */
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  /** Sliding window length in ms for POST /api/chat rate limiting (default: 1 minute). */
  CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
});

export type AppConfig = z.infer<typeof EnvSchema>;

/**
 * Reads and validates configuration. Throws a message listing the missing or
 * invalid variable names only, never their values.
 */
/** Legacy variables that are no longer read; reported at startup. */
export function ignoredLegacyVariables(source: NodeJS.ProcessEnv = process.env): string[] {
  return source.GEMMA_MODEL && !source.GEMINI_MODEL ? ['GEMMA_MODEL'] : [];
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse({
    ...source,
    GEMINI_API_KEY: source.GEMINI_API_KEY || source.GEMMA_API_KEY,
    GEMINI_SYSTEM_INSTRUCTION_MODE: source.GEMINI_SYSTEM_INSTRUCTION_MODE || source.GEMMA_SYSTEM_INSTRUCTION_MODE,
    // An empty line in .env (`FCM_SERVICE_ACCOUNT_FILE=`) means "not set".
    FCM_SERVICE_ACCOUNT_FILE: source.FCM_SERVICE_ACCOUNT_FILE || undefined,
    FCM_SERVICE_ACCOUNT_JSON: source.FCM_SERVICE_ACCOUNT_JSON || undefined,
  });
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
