import type { Context, MiddlewareHandler } from 'hono';

import { ApiError } from '../errors.js';
import type { AppEnv } from '../types/app.types.js';

export interface RateLimitOptions {
  /** Maximum number of requests allowed per key within `windowMs`. */
  maxRequests: number;
  /** Sliding window duration in milliseconds. */
  windowMs: number;
  /** Injectable clock (ms since epoch) for deterministic tests. */
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds to wait before the next request is allowed (0 when allowed). */
  retryAfterS: number;
  /** Unix timestamp (seconds) when the oldest counted request leaves the window. */
  resetAtS: number;
}

/** Default chat rate limit: 5 requests per 1 minute per user. */
export const DEFAULT_CHAT_RATE_LIMIT = {
  maxRequests: 5,
  windowMs: 60_000,
} as const;

/**
 * In-memory sliding-window rate limiter keyed per user (or arbitrary string).
 *
 * Keeps at most `maxRequests` timestamps per active key. Rejected requests do
 * not consume quota. Like `LoginThrottle`, state is per-process; a shared
 * store (Redis or PostgreSQL) is needed before running multiple instances.
 */
export class SlidingWindowRateLimiter {
  private readonly entries = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options: RateLimitOptions) {
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
  }

  consume(key: string): RateLimitDecision {
    const now = this.now();
    const cutoff = now - this.windowMs;
    const prev = this.entries.get(key);
    const recent = prev ? prev.filter((ts) => ts > cutoff) : [];

    if (recent.length >= this.maxRequests) {
      this.entries.set(key, recent);
      const oldest = recent[0]!;
      const resetAtMs = oldest + this.windowMs;
      const retryAfterS = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterS,
        resetAtS: Math.ceil(resetAtMs / 1000),
      };
    }

    recent.push(now);
    this.entries.set(key, recent);
    if (this.entries.size > 10_000) this.prune(cutoff);

    const resetAtMs = recent[0]! + this.windowMs;
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: this.maxRequests - recent.length,
      retryAfterS: 0,
      resetAtS: Math.ceil(resetAtMs / 1000),
    };
  }

  private prune(cutoff: number): void {
    for (const [key, timestamps] of this.entries) {
      const latest = timestamps.at(-1);
      if (latest === undefined || latest <= cutoff) this.entries.delete(key);
    }
  }
}

/**
 * Enforces `limiter` on requests using the key returned by `keyOf(c)`.
 * Adds `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`
 * headers, and rejects over-limit requests with 429 `TOO_MANY_REQUESTS` +
 * `Retry-After`.
 */
export function rateLimit(
  limiter: SlidingWindowRateLimiter,
  keyOf: (c: Context<AppEnv>) => string,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const decision = limiter.consume(keyOf(c));
    c.header('X-RateLimit-Limit', String(decision.limit));
    c.header('X-RateLimit-Remaining', String(decision.remaining));
    c.header('X-RateLimit-Reset', String(decision.resetAtS));

    if (!decision.allowed) {
      throw new ApiError(
        429,
        'TOO_MANY_REQUESTS',
        `Too many chat requests. Please try again in ${decision.retryAfterS} seconds.`,
        decision.retryAfterS,
      );
    }

    await next();
  };
}
