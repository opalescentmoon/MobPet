import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.js';
import type { AuthService, SignedIn } from '../services/auth/auth.service.js';
import type { AppEnv } from '../types/app.types.js';
import { EmailSchema, NewPasswordSchema, UsernameSchema, validationHook } from './validation.js';

export const RegisterSchema = z.object({
  username: UsernameSchema,
  email: EmailSchema,
  password: NewPasswordSchema,
});

export const LoginSchema = z.object({
  /** Username or email; an "@" means email. */
  identifier: z.string().trim().toLowerCase().min(1, 'Required').max(254),
  password: z.string().min(1, 'Required').max(128),
});

export const signedInBody = (s: SignedIn) => ({
  ok: true as const,
  data: { token: s.token, expiresAt: s.expiresAt.toISOString(), user: s.user },
});

/** /api/auth: register, sign in, sign out. */
export function createAuthRoutes(auth: AuthService) {
  const routes = new Hono<AppEnv>();

  routes.post('/register', zValidator('json', RegisterSchema, validationHook), async (c) => {
    const body = c.req.valid('json');
    return c.json(signedInBody(await auth.register(body)), 201);
  });

  routes.post('/login', zValidator('json', LoginSchema, validationHook), async (c) => {
    const { identifier, password } = c.req.valid('json');
    return c.json(signedInBody(await auth.login(identifier, password)));
  });

  routes.post('/logout', requireAuth(auth), async (c) => {
    await auth.logout(c.get('auth')!);
    return c.json({ ok: true as const, data: null });
  });

  return routes;
}
