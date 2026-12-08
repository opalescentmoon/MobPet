import type { AIContext } from '../../types/chat.types.js';

/**
 * Provider-agnostic text generation. Implementations map AIContext to their
 * own API and throw AIServiceError on failure. Swap providers or models by
 * passing a different implementation to createApp().
 */
export interface AIService {
  generateReply(context: AIContext, requestId?: string): Promise<string>;
}

export type AIErrorKind = 'timeout' | 'provider' | 'empty_response';

/**
 * Error with a safe, generic shape. `cause` is for server logs only and is
 * never sent to the client.
 */
export class AIServiceError extends Error {
  /** HTTP status the provider answered with, when there was one. */
  readonly httpStatus: number | undefined;

  constructor(
    readonly kind: AIErrorKind,
    message: string,
    options?: { cause?: unknown; httpStatus?: number },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.httpStatus = options?.httpStatus;
    this.name = 'AIServiceError';
  }
}
