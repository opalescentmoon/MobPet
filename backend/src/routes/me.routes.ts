import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.js';
import type { AuthService } from '../services/auth/auth.service.js';
import { APPEARANCE_VALUES, GENDER_VALUES, type ProfileService } from '../services/profile.service.js';
import type { AppEnv } from '../types/app.types.js';
import { CalendarDateSchema, latestTodayIso, MIN_BIRTHDAY, validationHook } from './validation.js';

export const BIO_MAX = 800;
export const PERSONALITY_MAX = 500;
export const CHARACTER_NAME_MAX = 60;
export const NICKNAME_MAX = 60;

const atLeastOneField = (body: object) => Object.values(body).some((v) => v !== undefined);

/** Bot Profile page. Every field optional; unknown fields are refused. */
export const CharacterProfileUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Must not be empty')
      .max(CHARACTER_NAME_MAX, `Must be at most ${CHARACTER_NAME_MAX} characters`)
      .optional(),
    gender: z.enum(GENDER_VALUES).optional(),
    // Kept exactly as typed (line breaks included); only the length is checked.
    bio: z.string().max(BIO_MAX, `Must be at most ${BIO_MAX} characters`).optional(),
    personality: z.string().max(PERSONALITY_MAX, `Must be at most ${PERSONALITY_MAX} characters`).optional(),
  })
  .strict()
  .refine(atLeastOneField, 'Send at least one field to change');

/**
 * User Settings page. `nickname` and `birthday` accept null (or an empty
 * nickname) to clear them. The birthday is a date only and may not be in the
 * future.
 */
export const UserSettingsUpdateSchema = z
  .object({
    nickname: z
      .string()
      .trim()
      .max(NICKNAME_MAX, `Must be at most ${NICKNAME_MAX} characters`)
      .transform((s) => (s === '' ? null : s))
      .nullable()
      .optional(),
    birthday: CalendarDateSchema.refine((d) => d >= MIN_BIRTHDAY, `Must be on or after ${MIN_BIRTHDAY}`)
      .refine((d) => d <= latestTodayIso(), 'Must not be in the future')
      .nullable()
      .optional(),
    notificationsEnabled: z.boolean().optional(),
    appearance: z.enum(APPEARANCE_VALUES).optional(),
  })
  .strict()
  .refine(atLeastOneField, 'Send at least one field to change');

export const PushTokenSchema = z.object({
  token: z.string().min(1).max(4096),
  platform: z.enum(['android', 'ios']),
});

export const PushTokenRemoveSchema = z.object({ token: z.string().min(1).max(4096) });

/** /api/me: the signed-in user's own data. The user is always the session's. */
export function createMeRoutes(auth: AuthService, profile: ProfileService) {
  const routes = new Hono<AppEnv>();
  routes.use('*', requireAuth(auth));
  const ok = <T>(data: T) => ({ ok: true as const, data });

  routes.get('/', async (c) => c.json(ok(await auth.getUser(c.get('auth')!))));

  routes.get('/character', async (c) => c.json(ok(await profile.getCharacter(c.get('auth')!.userId))));

  routes.patch('/character', zValidator('json', CharacterProfileUpdateSchema, validationHook), async (c) => {
    const update = c.req.valid('json');
    return c.json(ok(await profile.updateCharacter(c.get('auth')!.userId, update)));
  });

  routes.get('/settings', async (c) => c.json(ok(await profile.getSettings(c.get('auth')!.userId))));

  routes.patch('/settings', zValidator('json', UserSettingsUpdateSchema, validationHook), async (c) => {
    const update = c.req.valid('json');
    return c.json(ok(await profile.updateSettings(c.get('auth')!.userId, update)));
  });

  routes.put('/push-token', zValidator('json', PushTokenSchema, validationHook), async (c) => {
    const { token, platform } = c.req.valid('json');
    const { userId, sessionId } = c.get('auth')!;
    await profile.registerPushDevice(userId, sessionId, token, platform);
    return c.json(ok(null));
  });

  routes.delete('/push-token', zValidator('json', PushTokenRemoveSchema, validationHook), async (c) => {
    await profile.unregisterPushDevice(c.get('auth')!.userId, c.req.valid('json').token);
    return c.json(ok(null));
  });

  return routes;
}
