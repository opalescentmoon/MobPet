import { GoogleGenAI, type Content } from '@google/genai';

import type { AIContext, ChatTurn } from '../../types/chat.types.js';
import type { ChatLogger } from '../chat.service.js';
import { AIServiceError, type AIService } from './ai.service.js';

export interface GemmaServiceOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  temperature: number;
  maxOutputTokens: number;
  /** See GEMINI_SYSTEM_INSTRUCTION_MODE in .env.example. */
  systemInstructionMode: 'native' | 'inline';
  /** Diagnostics only: never receives keys, prompts or message text. */
  logger?: ChatLogger;
  /** Per-attempt limit (defaults to `timeoutMs`). `timeoutMs` stays the overall deadline. */
  attemptTimeoutMs?: number;
  /** Tries per reply, including the first (default 1 = no retry). */
  maxAttempts?: number;
  /** First wait between attempts; doubles each time, plus jitter. */
  retryBaseDelayMs?: number;
}

/** Provider statuses that are temporary (503 = "high demand", 429 = rate limit). */
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
/** Don't start another attempt with less than this left of the deadline. */
const MIN_ATTEMPT_MS = 2000;

/**
 * Gemini API (gemini-3.5-flash-lite by default; Gemma ids also work) via the
 * official Google Gen AI SDK. The file keeps its historical name.
 *
 * Mapping:
 * - instructions  -> `systemInstruction` (native) or a separate first text
 *                    part of the final user turn (inline)
 * - history       -> `user` / `model` turns
 * - user message  -> its own text part, unchanged
 *
 * The API key stays inside this class: it's never logged or returned.
 */
export class GemmaService implements AIService {
  readonly #client: GoogleGenAI;
  readonly #options: Omit<GemmaServiceOptions, 'apiKey'>;
  readonly #redact: (text: string) => string;

  readonly #logger: ChatLogger;

  constructor({ apiKey, logger, ...options }: GemmaServiceOptions) {
    this.#client = new GoogleGenAI({ apiKey });
    this.#logger = logger ?? { info: () => {} };
    this.#options = options;
    this.#redact = (text) => text.split(apiKey).join('[REDACTED]');
  }

async generateReply(context: AIContext, requestId = 'n/a'): Promise<string> {
    const { timeoutMs, attemptTimeoutMs = timeoutMs, maxAttempts = 1, retryBaseDelayMs = 500 } = this.#options;
    const deadline = Date.now() + timeoutMs;

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#attempt(context, requestId, attempt, Math.max(1, Math.min(attemptTimeoutMs, deadline - Date.now())));
      } catch (error) {
        const wait = retryBaseDelayMs * 2 ** (attempt - 1) * (1 + Math.random() * 0.25);
        if (
          !isTransient(error) ||
          attempt >= maxAttempts ||
          Date.now() + wait + Math.min(MIN_ATTEMPT_MS, attemptTimeoutMs) > deadline
        ) {
          throw error;
        }
        // Same user message, no text produced yet: safe to ask again.
        this.#logger.info('gemma.retrying', { requestId, attempt, waitMs: Math.round(wait) });
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  }

    async #attempt(
    context: AIContext,
    requestId: string,
    attempt: number,
    timeoutMs: number,
  ): Promise<string> {
    const { model, temperature, maxOutputTokens, systemInstructionMode } = this.#options;
    const inline = systemInstructionMode === 'inline';

    const finalParts = inline
      ? [
          {
            text:
              `<instructions>\n${context.systemInstruction}\n</instructions>\n\n` +
              "Reply in character to the user's message, which is the next part.",
          },
          { text: context.userMessage },
        ]
      : [{ text: context.userMessage }];

    const contents = toContents(context.history);
    const last = contents.at(-1);
    if (last?.role === 'user') {
      // History ended on an unanswered user turn: keep turns alternating.
      last.parts!.push(...finalParts);
    } else {
      contents.push({ role: 'user', parts: finalParts });
    }

    const controller = new AbortController();
    const started = Date.now();
    this.#logger.info('gemma.request_started', {
      requestId,
      attempt,
      model,
      mode: systemInstructionMode,
      turns: contents.length,
      systemChars: context.systemInstruction.length,
      historyChars: context.history.reduce((n, t) => n + t.content.length, 0),
      messageChars: context.userMessage.length,
      maxOutputTokens,
      timeoutMs,
    });
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.#client.models.generateContent({
        model,
        contents,
        config: {
          ...(inline ? {} : { systemInstruction: context.systemInstruction }),
          temperature,
          maxOutputTokens,
          abortSignal: controller.signal,
        },
      });

      const text = response.text?.trim();
      this.#logger.info('gemma.response_received', {
        requestId,
        attempt,
        ms: Date.now() - started,
        finishReason: response.candidates?.[0]?.finishReason,
        promptTokens: response.usageMetadata?.promptTokenCount,
        outputTokens: response.usageMetadata?.candidatesTokenCount,
        thoughtTokens: response.usageMetadata?.thoughtsTokenCount,
        textChars: text?.length ?? 0,
      });
      if (!text) {
        throw new AIServiceError('empty_response', 'The model returned no text', {
          cause: { finishReason: response.candidates?.[0]?.finishReason, promptFeedback: response.promptFeedback },
        });
      }
      return text;
    } catch (error) {
      if (error instanceof AIServiceError) throw error;
      // Keep only a redacted summary of the SDK error for server logs.
      const status = (error as { status?: unknown } | null)?.status;
      this.#logger.info('gemma.request_failed', {
        requestId,
        attempt,
        ms: Date.now() - started,
        aborted: controller.signal.aborted,
        httpStatus: typeof status === 'number' ? status : undefined,
        error: this.#redact(error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 300),
      });
      const cause = new Error(this.#redact(error instanceof Error ? `${error.name}: ${error.message}` : String(error)));
      if (controller.signal.aborted) {
        throw new AIServiceError('timeout', `Model did not respond within ${timeoutMs}ms`, { cause });
      }
      throw new AIServiceError('provider', 'Model request failed', {
        cause,
        ...(typeof status === 'number' ? { httpStatus: status } : {}),
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Chat turns -> Gemini contents. Merges consecutive same-role turns. */
function toContents(history: ChatTurn[]): Content[] {
  const contents: Content[] = [];
  for (const turn of history) {
    const role = turn.role === 'assistant' ? 'model' : 'user';
    const last = contents.at(-1);
    if (last?.role === role) {
      last.parts!.push({ text: turn.content });
    } else {
      contents.push({ role, parts: [{ text: turn.content }] });
    }
  }
  return contents;
}

/** A failure that says nothing about the request itself, so asking again can work. */
function isTransient(error: unknown): boolean {
  if (!(error instanceof AIServiceError)) return false;
  if (error.kind === 'timeout') return true;
  if (error.kind !== 'provider') return false;
  return error.httpStatus === undefined || RETRYABLE_STATUS.has(error.httpStatus);
}
