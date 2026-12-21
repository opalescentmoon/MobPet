import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { ErrorCode } from './types/chat.types.js';

/**
 * An expected failure with a safe, user-facing message. The error handler
 * turns it into the standard `{ ok: false, error: { code, message } }` body
 * with `status` (plus a Retry-After header when `retryAfterS` is set).
 */
export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: ErrorCode,
    message: string,
    readonly retryAfterS?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const unauthorized = (message = 'Please sign in again.') => new ApiError(401, 'UNAUTHORIZED', message);
