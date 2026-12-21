import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.js';
import type { AuthService } from '../services/auth/auth.service.js';
import type { AppEnv } from '../types/app.types.js';
import { signedInBody } from './auth.routes.js';
import { CurrentPasswordSchema, EmailSchema, NewPasswordSchema, validationHook } from './validation.js';

export const ChangeEmailSchema = z.object({
  newEmail: EmailSchema,
  currentPassword: CurrentPasswordSchema,
});

export const ChangePasswordSchema = z
  .object({
    currentPassword: CurrentPasswordSchema,
    newPassword: NewPasswordSchema,
    confirmNewPassword: z.string(),
  })
  .refine((b) => b.newPassword === b.confirmNewPassword, {
    path: ['confirmNewPassword'],
    message: 'Passwords do not match',
  });

/** The exact word the user types to confirm, so a stray tap can never delete an account. */
export const DELETE_CONFIRMATION = 'DELETE';

export const DeleteAccountSchema = z.object({
  password: CurrentPasswordSchema,
  confirmation: z.literal(DELETE_CONFIRMATION, { error: `Type ${DELETE_CONFIRMATION} to confirm` }),
});

/** /api/account: sensitive changes. Each needs the current password again. */
export function createAccountRoutes(auth: AuthService) {
  const routes = new Hono<AppEnv>();
  routes.use('*', requireAuth(auth));

  routes.post('/email', zValidator('json', ChangeEmailSchema, validationHook), async (c) => {
    const { newEmail, currentPassword } = c.req.valid('json');
    const user = await auth.changeEmail(c.get('auth')!, currentPassword, newEmail);
    // No mail infrastructure exists, so the address is stored unverified.
    return c.json({ ok: true as const, data: { user, emailVerified: false } });
  });

  /** Ends every session; the response carries this device's new session token. */
  routes.post('/password', zValidator('json', ChangePasswordSchema, validationHook), async (c) => {
    const { currentPassword, newPassword } = c.req.valid('json');
    return c.json(signedInBody(await auth.changePassword(c.get('auth')!, currentPassword, newPassword)));
  });

  routes.post('/delete', zValidator('json', DeleteAccountSchema, validationHook), async (c) => {
    await auth.deleteAccount(c.get('auth')!, c.req.valid('json').password);
    return c.json({ ok: true as const, data: null });
  });

  return routes;
}
