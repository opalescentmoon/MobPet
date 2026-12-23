import { Hono } from 'hono';
import { describeRoute, validator } from 'hono-openapi';
import { z } from 'zod';

import { requireAccounts, requireAuth } from '../middleware/auth.js';
import {
  appearanceFields,
  bearer,
  OkAppearanceSchema,
  OkBotProfileSchema,
  OkChatHistorySchema,
  OkNullSchema,
  OkUserSchema,
  OkUserSettingsSchema,
  responses,
} from '../schemas/account.openapi.schemas.js';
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
  .refine(atLeastOneField, 'Send at least one field to change')
  .meta({ id: 'BotProfileUpdate', description: 'Only the fields to change.' });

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
  .refine(atLeastOneField, 'Send at least one field to change')
  .meta({ id: 'UserSettingsUpdate', description: 'Only the fields to change. `null` clears nickname or birthday.' });

/**
 * Wardrobe Save: the whole look, every field required. Only catalog ids
 * (config/wardrobe-catalog.ts) are accepted, never file names or paths;
 * anything else, or an extra field, is a 400.
 */
export const AppearanceUpdateSchema = z
  .object(appearanceFields)
  .strict()
  .meta({ id: 'AppearanceUpdate', description: 'The whole look. Replaces the saved one.' });

export const PushTokenSchema = z
  .object({
    token: z.string().min(1).max(4096).meta({ description: 'FCM registration token of this device.' }),
    platform: z.enum(['android', 'ios']),
  })
  .meta({ id: 'PushTokenRegister' });

export const PushTokenRemoveSchema = z
  .object({ token: z.string().min(1).max(4096) })
  .meta({ id: 'PushTokenRemove' });

/**
 * /api/me: the signed-in user's own data. The user is always the session's.
 * Without a database (no [auth]) every call is a 503.
 */
export function createMeRoutes(auth: AuthService | undefined, profile: ProfileService | undefined) {
  const routes = new Hono<AppEnv>();
  routes.use('*', requireAccounts(auth !== undefined && profile !== undefined), requireAuth(auth));
  const ok = <T>(data: T) => ({ ok: true as const, data });
  const me = (summary: string, operationId: string, description: string, schema: z.ZodType, errors: (400 | 401)[] = [401]) =>
    describeRoute({
      operationId,
      tags: ['Profile & Settings'],
      summary,
      description,
      security: bearer,
      responses: responses({ schema, description: 'OK.' }, errors),
    });

  routes.get('/', me('Current account', 'getMe', 'The signed-in account.', OkUserSchema), async (c) =>
    c.json(ok(await auth!.getUser(c.get('auth')!))),
  );

  routes.get(
    '/character',
    me('Get the Bot Profile', 'getBotProfile', "The active companion's name, gender, bio and personality.", OkBotProfileSchema),
    async (c) => c.json(ok(await profile!.getCharacter(c.get('auth')!.userId))),
  );

  routes.patch(
    '/character',
    me(
      'Update the Bot Profile',
      'updateBotProfile',
      'Changes only the fields sent. Bio at most 800 and personality at most 500 characters. The next chat reply uses the new profile.',
      OkBotProfileSchema,
      [400, 401],
    ),
    validator('json', CharacterProfileUpdateSchema, validationHook),
    async (c) => {
      const update = c.req.valid('json');
      return c.json(ok(await profile!.updateCharacter(c.get('auth')!.userId, update)));
    },
  );

  routes.get(
    '/character/messages',
    me(
      'Chat history',
      'getChatHistory',
      'The latest 100 messages with the active companion (the user\'s and its replies), oldest first. Every reply from POST /api/chat is saved here together with the message it answers.',
      OkChatHistorySchema,
    ),
    async (c) => c.json(ok({ messages: await profile!.getChatHistory(c.get('auth')!.userId) })),
  );

  routes.get(
    '/character/appearance',
    me(
      'Get the companion look',
      'getAppearance',
      "The active companion's Wardrobe choices, as ids of the app's bundled artwork. The default look until one is saved.",
      OkAppearanceSchema,
    ),
    async (c) => c.json(ok(await profile!.getAppearance(c.get('auth')!.userId))),
  );

  routes.put(
    '/character/appearance',
    me(
      'Save the companion look',
      'updateAppearance',
      "Replaces the active companion's look (the Wardrobe's Save). Unknown ids are refused. Nothing is written when the look is unchanged.",
      OkAppearanceSchema,
      [400, 401],
    ),
    validator('json', AppearanceUpdateSchema, validationHook),
    async (c) => c.json(ok(await profile!.updateAppearance(c.get('auth')!.userId, c.req.valid('json')))),
  );

  routes.get(
    '/settings',
    me('Get User Settings', 'getSettings', 'Nickname, birthday, notifications and appearance.', OkUserSettingsSchema),
    async (c) => c.json(ok(await profile!.getSettings(c.get('auth')!.userId))),
  );

  routes.patch(
    '/settings',
    me(
      'Update User Settings',
      'updateSettings',
      'Changes only the fields sent. The birthday is a date (`YYYY-MM-DD`), never in the future. `notificationsEnabled: false` stops the inactivity notification.',
      OkUserSettingsSchema,
      [400, 401],
    ),
    validator('json', UserSettingsUpdateSchema, validationHook),
    async (c) => {
      const update = c.req.valid('json');
      return c.json(ok(await profile!.updateSettings(c.get('auth')!.userId, update)));
    },
  );

  routes.put(
    '/push-token',
    me(
      'Register this device for push',
      'registerPushToken',
      "Links this device's FCM token to the session. Sent again whenever the token changes.",
      OkNullSchema,
      [400, 401],
    ),
    validator('json', PushTokenSchema, validationHook),
    async (c) => {
      const { token, platform } = c.req.valid('json');
      const { userId, sessionId } = c.get('auth')!;
      await profile!.registerPushDevice(userId, sessionId, token, platform);
      return c.json(ok(null));
    },
  );

  routes.delete(
    '/push-token',
    me('Unregister a push token', 'removePushToken', 'Stops notifications to that device.', OkNullSchema, [400, 401]),
    validator('json', PushTokenRemoveSchema, validationHook),
    async (c) => {
      await profile!.unregisterPushDevice(c.get('auth')!.userId, c.req.valid('json').token);
      return c.json(ok(null));
    },
  );

  return routes;
}
