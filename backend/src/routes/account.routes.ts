import { Hono } from 'hono';
import { describeRoute, validator } from 'hono-openapi';
import { z } from 'zod';

import { requireAccounts, requireAuth } from '../middleware/auth.js';
import {
  bearer,
  OkEmailChangedSchema,
  OkNullSchema,
  OkSessionSchema,
  responses,
} from '../schemas/account.openapi.schemas.js';
import type { AuthService } from '../services/auth/auth.service.js';
import type { AppEnv } from '../types/app.types.js';
import { signedInBody } from './auth.routes.js';
import { CurrentPasswordSchema, EmailSchema, NewPasswordSchema, validationHook } from './validation.js';

export const ChangeEmailSchema = z
  .object({
    newEmail: EmailSchema,
    currentPassword: CurrentPasswordSchema,
  })
  .meta({ id: 'ChangeEmailRequest' });

export const ChangePasswordSchema = z
  .object({
    currentPassword: CurrentPasswordSchema,
    newPassword: NewPasswordSchema,
    confirmNewPassword: z.string(),
  })
  .refine((b) => b.newPassword === b.confirmNewPassword, {
    path: ['confirmNewPassword'],
    message: 'Passwords do not match',
  })
  .meta({ id: 'ChangePasswordRequest' });

/** The exact word the user types to confirm, so a stray tap can never delete an account. */
export const DELETE_CONFIRMATION = 'DELETE';

export const DeleteAccountSchema = z
  .object({
    password: CurrentPasswordSchema,
    confirmation: z.literal(DELETE_CONFIRMATION, { error: `Type ${DELETE_CONFIRMATION} to confirm` }),
  })
  .meta({ id: 'DeleteAccountRequest' });

/**
 * /api/account: sensitive changes. Each needs the current password again.
 * Without a database (no [auth]) every call is a 503.
 */
export function createAccountRoutes(auth: AuthService | undefined) {
  const routes = new Hono<AppEnv>();
  routes.use('*', requireAccounts(auth !== undefined), requireAuth(auth));
  const tags = ['Account'];

  routes.post(
    '/email',
    describeRoute({
      operationId: 'changeEmail',
      tags,
      summary: 'Change email',
      description:
        'Needs the current password. The new email is stored lower-case and is **not verified**: no email sending exists yet.',
      security: bearer,
      responses: responses({ schema: OkEmailChangedSchema, description: 'Email changed.' }, [400, 401, 403, 409, 429]),
    }),
    validator('json', ChangeEmailSchema, validationHook),
    async (c) => {
      const { newEmail, currentPassword } = c.req.valid('json');
      const user = await auth!.changeEmail(c.get('auth')!, currentPassword, newEmail);
      // No mail infrastructure exists, so the address is stored unverified.
      return c.json({ ok: true as const, data: { user, emailVerified: false } });
    },
  );

  /** Ends every session; the response carries this device's new session token. */
  routes.post(
    '/password',
    describeRoute({
      operationId: 'changePassword',
      tags,
      summary: 'Change password',
      description:
        "Needs the current password. Ends every session (other devices are signed out) and returns this device's new session.",
      security: bearer,
      responses: responses({ schema: OkSessionSchema, description: 'Password changed; new session.' }, [400, 401, 403, 429]),
    }),
    validator('json', ChangePasswordSchema, validationHook),
    async (c) => {
      const { currentPassword, newPassword } = c.req.valid('json');
      return c.json(signedInBody(await auth!.changePassword(c.get('auth')!, currentPassword, newPassword)));
    },
  );

  routes.post(
    '/delete',
    describeRoute({
      operationId: 'deleteAccount',
      tags,
      summary: 'Delete account',
      description:
        'Needs the password and `confirmation: "DELETE"`. Soft delete: every session and push token ends and sign-in is refused; the username and email stay reserved.',
      security: bearer,
      responses: responses({ schema: OkNullSchema, description: 'Account deleted.' }, [400, 401, 403, 429]),
    }),
    validator('json', DeleteAccountSchema, validationHook),
    async (c) => {
      await auth!.deleteAccount(c.get('auth')!, c.req.valid('json').password);
      return c.json({ ok: true as const, data: null });
    },
  );

  return routes;
}
