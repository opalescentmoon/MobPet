import { Hono } from 'hono';
import { describeRoute, validator } from 'hono-openapi';
import { z } from 'zod';

import { requireAccounts, requireAuth } from '../middleware/auth.js';
import { bearer, OkNullSchema, OkSessionSchema, responses } from '../schemas/account.openapi.schemas.js';
import type { AuthService, SignedIn } from '../services/auth/auth.service.js';
import type { AppEnv } from '../types/app.types.js';
import { EmailSchema, NewPasswordSchema, UsernameSchema, validationHook } from './validation.js';

export const RegisterSchema = z
  .object({
    username: UsernameSchema,
    email: EmailSchema,
    password: NewPasswordSchema,
  })
  .meta({ id: 'RegisterRequest' });

export const LoginSchema = z
  .object({
    /** Username or email; an "@" means email. */
    identifier: z.string().trim().toLowerCase().min(1, 'Required').max(254).meta({ example: 'bun' }),
    password: z.string().min(1, 'Required').max(128),
  })
  .meta({ id: 'LoginRequest' });

export const signedInBody = (s: SignedIn) => ({
  ok: true as const,
  data: { token: s.token, expiresAt: s.expiresAt.toISOString(), user: s.user },
});

/** /api/auth: register, sign in, sign out. Without a database (no [auth]) every call is a 503. */
export function createAuthRoutes(auth: AuthService | undefined) {
  const routes = new Hono<AppEnv>();
  routes.use('*', requireAccounts(auth !== undefined));

  routes.post(
    '/register',
    describeRoute({
      operationId: 'register',
      tags: ['Account'],
      summary: 'Create an account',
      description:
        'Creates the account, its settings and the default companion (Mochi), and signs in. Usernames and emails are stored lower-case.',
      responses: responses({ status: 201, schema: OkSessionSchema, description: 'Signed in.' }, [400, 409]),
    }),
    validator('json', RegisterSchema, validationHook),
    async (c) => {
      const body = c.req.valid('json');
      return c.json(signedInBody(await auth!.register(body)), 201);
    },
  );

  routes.post(
    '/login',
    describeRoute({
      operationId: 'login',
      tags: ['Account'],
      summary: 'Sign in',
      description:
        'Sign in with a username or an email. After 5 wrong passwords further attempts are refused for a while (429).',
      responses: responses({ schema: OkSessionSchema, description: 'Signed in.' }, [400, 401, 429]),
    }),
    validator('json', LoginSchema, validationHook),
    async (c) => {
      const { identifier, password } = c.req.valid('json');
      return c.json(signedInBody(await auth!.login(identifier, password)));
    },
  );

  routes.post(
    '/logout',
    describeRoute({
      operationId: 'logout',
      tags: ['Account'],
      summary: 'Sign out',
      description: "Ends this session on the server and forgets this device's push token.",
      security: bearer,
      responses: responses({ schema: OkNullSchema, description: 'Signed out.' }, [401]),
    }),
    requireAuth(auth),
    async (c) => {
      await auth!.logout(c.get('auth')!);
      return c.json({ ok: true as const, data: null });
    },
  );

  return routes;
}
