import { resolver } from 'hono-openapi';
import { z } from 'zod';

import {
  ACCESSORIES,
  BOTTOMS,
  EYE_SHAPES,
  BACK_HAIRS,
  FRONT_HAIRS,
  HAIR_COLORS,
  IRIS_COLORS,
  MOUTHS,
  TOPS,
} from '../config/wardrobe-catalog.js';
import { APPEARANCE_VALUES, GENDER_VALUES } from '../services/profile.service.js';
import { ChatErrorResponseSchema } from './openapi.schemas.js';

// OpenAPI-only response schemas and helpers for /api/auth, /api/me and
// /api/account. Request bodies are documented from the routes' own Zod
// validators, so they can never drift from what is enforced.

export const PublicUserSchema = z
  .object({
    id: z.string().meta({ example: '0b1f…' }),
    username: z.string().meta({ example: 'bun' }),
    email: z.string().meta({ example: 'bun@example.com' }),
  })
  .meta({ id: 'PublicUser', description: 'The signed-in account.' });

export const SessionSchema = z
  .object({
    token: z.string().meta({ description: 'Opaque bearer token. Send as `Authorization: Bearer <token>`.' }),
    expiresAt: z.string().meta({ description: 'ISO-8601 expiry time.', example: '2027-01-20T10:00:00.000Z' }),
    user: PublicUserSchema,
  })
  .meta({ id: 'Session', description: 'A new session (register, sign-in, password change).' });

export const BotProfileSchema = z
  .object({
    id: z.string(),
    name: z.string().meta({ example: 'Mochi' }),
    gender: z.enum(GENDER_VALUES),
    bio: z.string().meta({ description: 'At most 800 characters.' }),
    personality: z.string().meta({ description: 'At most 500 characters.' }),
    avatarUrl: z.null().meta({ description: 'Always null: picture upload is not implemented.' }),
  })
  .meta({ id: 'BotProfile', description: "The user's active companion, as shown on the Bot Profile page." });

export const UserSettingsSchema = z
  .object({
    username: z.string(),
    email: z.string(),
    nickname: z.string().nullable().meta({ description: 'Fills `{{user}}` in the prompt.' }),
    birthday: z.string().nullable().meta({ description: '`YYYY-MM-DD` or null.', example: '2004-02-29' }),
    notificationsEnabled: z.boolean(),
    appearance: z.enum(APPEARANCE_VALUES),
    avatarUrl: z.null(),
  })
  .meta({ id: 'UserSettings', description: 'The User Settings page.' });

/**
 * The companion's look, as stable ids of the app's bundled artwork. Shared by
 * the Wardrobe's request (strict, in routes/me.routes.ts) and its response.
 */
export const appearanceFields = {
  frontHair: z.enum(FRONT_HAIRS).meta({ description: 'The fringe and sides, in front of the face.' }),
  backHair: z.enum(BACK_HAIRS).meta({ description: 'The hair behind the head; any front with any back.' }),
  hairColor: z.enum(HAIR_COLORS).meta({ description: 'Colours both hair layers.' }),
  eyes: z.enum(EYE_SHAPES).meta({ description: 'Eye shape.' }),
  iris: z.enum(IRIS_COLORS).meta({ description: 'Eye colour.' }),
  mouth: z.enum(MOUTHS),
  top: z.enum(TOPS).meta({ description: 'Body piece and both sleeves.' }),
  bottom: z.enum(BOTTOMS).meta({ description: 'Both legs.' }),
  accessory: z.enum(ACCESSORIES).nullable().meta({ description: 'null: none worn.' }),
};

export const AppearanceSchema = z
  .object(appearanceFields)
  .meta({ id: 'Appearance', description: "The active companion's look, chosen in the Wardrobe." });

export const EmailChangedSchema = z
  .object({
    user: PublicUserSchema,
    emailVerified: z.literal(false).meta({ description: 'Always false: no email verification exists yet.' }),
  })
  .meta({ id: 'EmailChanged' });

export const ChatHistorySchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            role: z.enum(['user', 'assistant']),
            content: z.string(),
            createdAt: z.string().meta({ format: 'date-time' }),
          })
          .meta({ id: 'ChatHistoryMessage' }),
      )
      .meta({ description: 'Oldest first.' }),
  })
  .meta({ id: 'ChatHistory' });

const ok = <T extends z.ZodType>(data: T, id: string) =>
  z.object({ ok: z.literal(true), data }).meta({ id });

export const OkSessionSchema = ok(SessionSchema, 'SessionResponse');
export const OkUserSchema = ok(PublicUserSchema, 'UserResponse');
export const OkBotProfileSchema = ok(BotProfileSchema, 'BotProfileResponse');
export const OkUserSettingsSchema = ok(UserSettingsSchema, 'UserSettingsResponse');
export const OkAppearanceSchema = ok(AppearanceSchema, 'AppearanceResponse');
export const OkChatHistorySchema = ok(ChatHistorySchema, 'ChatHistoryResponse');
export const OkEmailChangedSchema = ok(EmailChangedSchema, 'EmailChangedResponse');
export const OkNullSchema = ok(z.null(), 'EmptyResponse');

const json = (schema: z.ZodType, description: string) => ({
  description,
  content: { 'application/json': { schema: resolver(schema) } },
});

const ERROR_DESCRIPTIONS = {
  400: 'Invalid body (`INVALID_REQUEST`, `details` lists the fields).',
  401: 'Missing, invalid or expired session (`UNAUTHORIZED`), or wrong sign-in details (`INVALID_CREDENTIALS`).',
  403: 'The current password is wrong (`WRONG_PASSWORD`).',
  409: 'Username or email already used (`USERNAME_TAKEN` / `EMAIL_TAKEN`).',
  429: 'Too many wrong passwords (`TOO_MANY_ATTEMPTS`); see the `Retry-After` header.',
  503: 'The database is not configured (`SERVICE_UNAVAILABLE`).',
} as const;

type ErrorStatus = keyof typeof ERROR_DESCRIPTIONS;

/** Responses block: one success plus the listed errors (503 always included). */
export function responses(
  success: { status?: 200 | 201; schema: z.ZodType; description: string },
  errors: ErrorStatus[],
) {
  const out: Record<number, ReturnType<typeof json>> = {
    [success.status ?? 200]: json(success.schema, success.description),
  };
  for (const status of new Set<ErrorStatus>([...errors, 503])) {
    out[status] = json(ChatErrorResponseSchema, ERROR_DESCRIPTIONS[status]);
  }
  return out;
}

/** Marks an operation as needing `Authorization: Bearer <token>`. */
export const bearer = [{ bearerAuth: [] }];
