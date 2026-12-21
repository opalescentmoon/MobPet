import type { MiddlewareHandler } from 'hono';

import { ApiError, unauthorized } from '../errors.js';
import type { AuthService } from '../services/auth/auth.service.js';
import type { AppEnv } from '../types/app.types.js';

/** The token of `Authorization: Bearer <token>`, or undefined when the header is absent. */
function bearerToken(header: string | undefined): string | undefined | null {
  if (header === undefined) return undefined;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1]! : null;
}

async function resolve(auth: AuthService | undefined, header: string | undefined) {
  const token = bearerToken(header);
  if (token === undefined) return undefined;
  if (!auth) throw accountsUnavailable();
  if (token === null) throw unauthorized();
  const context = await auth.authenticate(token);
  if (!context) throw unauthorized();
  return context;
}

const accountsUnavailable = () =>
  new ApiError(503, 'SERVICE_UNAVAILABLE', 'Accounts are not available: the database is not configured.');

/**
 * Account routes always exist (so they are documented), but without a
 * database they answer 503 before anything else.
 */
export function requireAccounts(available: boolean): MiddlewareHandler<AppEnv> {
  return async (_c, next) => {
    if (!available) throw accountsUnavailable();
    await next();
  };
}

/** Rejects the request with 401 unless it carries a valid session. */
export function requireAuth(auth: AuthService | undefined): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const context = await resolve(auth, c.req.header('Authorization'));
    if (!context) throw unauthorized();
    c.set('auth', context);
    await next();
  };
}

/**
 * Anonymous requests pass through. A request that sends a token must send a
 * valid one: a bad or expired token is a 401, never silently anonymous.
 */
export function optionalAuth(auth: AuthService | undefined): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const context = await resolve(auth, c.req.header('Authorization'));
    if (context) c.set('auth', context);
    await next();
  };
}
