import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import { ApiError } from '../errors.js';
import type { AppEnv } from '../types/app.types.js';
import { AIServiceError } from '../services/ai/ai.service.js';
import { ChatGenerationError } from '../services/chat.service.js';
import type { ChatErrorResponse, ErrorCode } from '../types/chat.types.js';

export function errorBody(
  code: ErrorCode,
  message: string,
  extra: Partial<Omit<ChatErrorResponse, 'ok' | 'error'>> & {
    details?: ChatErrorResponse['error']['details'];
  } = {},
): ChatErrorResponse {
  const { details, ...rest } = extra;
  return { ok: false, error: { code, message, ...(details ? { details } : {}) }, ...rest };
}

/**
 * Turns any thrown error into the standard error shape. Only generic messages
 * reach the client: no stack traces, provider messages, or config details.
 */
export function createErrorHandler() {
  return (err: Error, c: Context<AppEnv>) => {
    const requestId = c.get('requestId');

    if (err instanceof ApiError) {
      if (err.retryAfterS) c.header('Retry-After', String(err.retryAfterS));
      return c.json(errorBody(err.code, err.message), err.status);
    }

    if (err instanceof HTTPException) {
      // e.g. malformed JSON from the validator.
      const status = err.status;
      const code: ErrorCode = status === 404 ? 'NOT_FOUND' : status < 500 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR';
      return c.json(errorBody(code, status < 500 ? err.message : 'Something went wrong.'), status);
    }

    if (err instanceof ChatGenerationError) {
      const aiError = err.cause instanceof AIServiceError ? err.cause : undefined;
      const timedOut = aiError?.kind === 'timeout';
      console.error(
        `[${requestId}] AI generation failed:`,
        aiError?.kind ?? 'unknown',
        describeCause(aiError?.cause ?? err.cause),
      );

      const status: ContentfulStatusCode = timedOut ? 504 : 502;
      const body = errorBody(
        timedOut ? 'AI_TIMEOUT' : 'AI_PROVIDER_ERROR',
        timedOut
          ? 'Your companion took too long to answer. Please try again.'
          : 'Your companion could not answer right now. Please try again.',
      );

      // Never leave someone who may be at risk with only an error.
      // (Not for the conservative fallback: there we don't know the user is at risk.)
      if (err.classification.requiresSafetyBehavior && err.classification.source === 'classifier') {
        body.supportFallback = {
          message:
            "I couldn't reply just now, but I don't want you to be alone with this. " +
            'Please reach out to someone you trust nearby, or use one of the contacts below.',
          crisisResources: err.crisisResources,
        };
      }
      return c.json(body, status);
    }

    console.error(`[${requestId}] Unhandled error:`, describeCause(err));
    return c.json(errorBody('INTERNAL_ERROR', 'Something went wrong. Please try again.'), 500);
  };
}

/** Logs the error type/message without dumping request data. */
function describeCause(cause: unknown): string {
  if (cause instanceof Error) return `${cause.name}: ${cause.message}`;
  try {
    return JSON.stringify(cause);
  } catch {
    return String(cause);
  }
}
