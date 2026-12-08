import { z } from 'zod';

const EnvSchema = z.object({
  GEMMA_API_KEY: z.string().min(1, 'GEMMA_API_KEY is required'),
  GEMMA_MODEL: z.string().min(1).default('gemma-4-31b-it'),
  /**
   * `native`: send instructions through the API's systemInstruction field.
   * `inline`: send them as a separate text part in the final user turn,
   * for models that reject systemInstruction.
   */
  GEMMA_SYSTEM_INSTRUCTION_MODE: z.enum(['native', 'inline']).default('native'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  /** Overall deadline for one reply, across attempts. */
  AI_ATTEMPT_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /** Gemma tries per reply (first try included) for 429/5xx/hung calls. */
  AI_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  AI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).default(500),
  AI_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.9),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1024),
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
});

export type AppConfig = z.infer<typeof EnvSchema>;

/**
 * Reads and validates configuration. Throws a message listing the missing or
 * invalid variable names only, never their values.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
