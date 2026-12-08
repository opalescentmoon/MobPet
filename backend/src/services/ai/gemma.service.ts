import { GoogleGenAI, type Content } from '@google/genai';

import type { AIContext, ChatTurn } from '../../types/chat.types.js';
import { AIServiceError, type AIService } from './ai.service.js';

export interface GemmaServiceOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  temperature: number;
  maxOutputTokens: number;
  /** See GEMMA_SYSTEM_INSTRUCTION_MODE in .env.example. */
  systemInstructionMode: 'native' | 'inline';
}

/**
 * Gemma via the Google Gen AI SDK (Gemini API).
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

  constructor({ apiKey, ...options }: GemmaServiceOptions) {
    this.#client = new GoogleGenAI({ apiKey });
    this.#options = options;
    this.#redact = (text) => text.split(apiKey).join('[REDACTED]');
  }

  async generateReply(context: AIContext): Promise<string> {
    const { model, timeoutMs, temperature, maxOutputTokens, systemInstructionMode } = this.#options;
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
      if (!text) {
        throw new AIServiceError('empty_response', 'The model returned no text', {
          cause: { finishReason: response.candidates?.[0]?.finishReason, promptFeedback: response.promptFeedback },
        });
      }
      return text;
    } catch (error) {
      if (error instanceof AIServiceError) throw error;
      // Keep only a redacted summary of the SDK error for server logs.
      const cause = new Error(this.#redact(error instanceof Error ? `${error.name}: ${error.message}` : String(error)));
      if (controller.signal.aborted) {
        throw new AIServiceError('timeout', `Model did not respond within ${timeoutMs}ms`, { cause });
      }
      throw new AIServiceError('provider', 'Model request failed', { cause });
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
