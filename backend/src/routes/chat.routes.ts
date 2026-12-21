import { Hono } from 'hono';
import { describeRoute, resolver, validator } from 'hono-openapi';
import { z } from 'zod';

import { optionalAuth } from '../middleware/auth.js';
import { errorBody } from '../middleware/error-handler.js';
import type { AuthService } from '../services/auth/auth.service.js';
import {
  CharacterProfileSchema,
  ChatErrorResponseSchema,
  ChatRequestSchema,
  ChatSuccessResponseSchema,
} from '../schemas/openapi.schemas.js';
import { IdempotencyConflictError, IdempotencyStore } from '../services/idempotency.service.js';
import type { ChatResult, ChatService } from '../services/chat.service.js';
import type { ProfileService } from '../services/profile.service.js';
import type { AppEnv } from '../types/app.types.js';
import type { CharacterProfile } from '../types/character.types.js';
import type { ChatRequest, ChatSuccessResponse } from '../types/chat.types.js';

export { CharacterProfileSchema, ChatRequestSchema };

/** Client-generated id of one message submission; reused by all its retries. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
const IdempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);

export interface ChatRouteAccounts {
  auth: AuthService;
  profile: ProfileService;
}

function formatIssuePath(path: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined): string {
  if (!path || path.length === 0) return '(body)';
  return (
    path
      .map((segment) =>
        typeof segment === 'object' && segment !== null && 'key' in segment ? String(segment.key) : String(segment),
      )
      .join('.') || '(body)'
  );
}

const requestIdHeader = {
  'X-Request-Id': {
    description: 'Server-generated request correlation UUID matching server logs.',
    schema: { type: 'string' as const, format: 'uuid' },
  },
};

export function createChatRoutes(
  chatService: ChatService,
  idempotency: IdempotencyStore<ChatResult> = new IdempotencyStore<ChatResult>(),
  accounts?: ChatRouteAccounts,
) {
  const routes = new Hono<AppEnv>();

  routes.post(
    '/',
    // A valid session switches to the saved profile; a bad token is a 401.
    optionalAuth(accounts?.auth),
    describeRoute({
      operationId: 'sendChatMessage',
      tags: ['Chat'],
      summary: 'Send a chat message to the companion',
      description:
        'Classifies the message for safety/content layers, assembles the character system instruction in priority order, and generates a reply from Gemini. Messages are never rejected based on classification; safety metadata is returned alongside the reply. Supply an optional `Idempotency-Key` header to safely deduplicate retries.',
      parameters: [
        {
          name: IDEMPOTENCY_HEADER,
          in: 'header',
          required: false,
          description:
            'Optional client-generated idempotency key (8–128 chars of A-Z, a-z, 0-9, _, -) reused across retries of a single message submission. Stored in memory for 10 minutes.',
          schema: {
            type: 'string',
            minLength: 8,
            maxLength: 128,
            pattern: '^[A-Za-z0-9_-]{8,128}$',
          },
        },
      ],
      responses: {
        200: {
          description: 'Companion reply and structured safety metadata.',
          headers: {
            ...requestIdHeader,
            'Idempotent-Replayed': {
              description: 'Set to `"true"` when returning a stored response for a replayed `Idempotency-Key`.',
              schema: { type: 'string', enum: ['true'] },
            },
          },
          content: {
            'application/json': {
              schema: resolver(ChatSuccessResponseSchema),
            },
          },
        },
        400: {
          description: 'Malformed JSON, invalid request body (`details` lists fields), or malformed `Idempotency-Key`.',
          headers: requestIdHeader,
          content: {
            'application/json': {
              schema: resolver(ChatErrorResponseSchema),
            },
          },
        },
        409: {
          description: 'Same `Idempotency-Key` was reused with a different request body (`IDEMPOTENCY_KEY_REUSED`).',
          headers: requestIdHeader,
          content: {
            'application/json': {
              schema: resolver(ChatErrorResponseSchema),
            },
          },
        },
        500: {
          description: 'Unexpected internal server error (`INTERNAL_ERROR`).',
          headers: requestIdHeader,
          content: {
            'application/json': {
              schema: resolver(ChatErrorResponseSchema),
            },
          },
        },
        502: {
          description:
            'AI provider failed or returned an empty response (`AI_PROVIDER_ERROR`). Includes `supportFallback` when the message was classified as safety-sensitive.',
          headers: requestIdHeader,
          content: {
            'application/json': {
              schema: resolver(ChatErrorResponseSchema),
            },
          },
        },
        504: {
          description:
            'AI provider exceeded `AI_TIMEOUT_MS` (`AI_TIMEOUT`). Includes `supportFallback` when the message was classified as safety-sensitive.',
          headers: requestIdHeader,
          content: {
            'application/json': {
              schema: resolver(ChatErrorResponseSchema),
            },
          },
        },
      },
    }),
    validator('json', ChatRequestSchema, (result, c) => {
      if (!result.success) {
        return c.json(
          errorBody('INVALID_REQUEST', 'The request body is invalid.', {
            details: result.error.map((issue) => ({
              path: formatIssuePath(issue.path),
              message: issue.message,
            })),
          }),
          400,
        );
      }
    }),
    async (c) => {
      const body = c.req.valid('json');
      console.log(
        'chat.validated',
        JSON.stringify({
          at: new Date().toISOString(),
          requestId: c.get('requestId'),
          clientRequestId: c.req.header(IDEMPOTENCY_HEADER),
          historyTurns: body.history.length,
          messageChars: body.message.length,
        }),
      );
      const auth = c.get('auth');
      let character: CharacterProfile;
      if (auth && accounts) {
        // The latest saved Bot Profile and nickname, read now, so an edit
        // applies to this very message. Whatever the client sent is ignored.
        character = await accounts.profile.resolveChatProfile(auth.userId);
        // Server time; AI replies and notifications never count as activity.
        await accounts.profile.recordChatActivity(auth.userId);
      } else if (body.character) {
        character = body.character;
      } else {
        return c.json(
          errorBody('INVALID_REQUEST', 'The request body is invalid.', {
            details: [{ path: 'character', message: 'Required when not signed in' }],
          }),
          400,
        );
      }

      const request: ChatRequest = {
        message: body.message,
        character,
        history: body.history,
        ...(body.locale ? { locale: body.locale } : {}),
      };
      // Retries of one signed-in submission must match even if the profile was
      // edited in between, so the server-side profile is not fingerprinted.
      const fingerprint = auth
        ? JSON.stringify({ message: body.message, history: body.history, locale: body.locale })
        : JSON.stringify(request);

      const rawKey = c.req.header(IDEMPOTENCY_HEADER);
      let result: ChatResult;
      if (rawKey === undefined) {
        result = await chatService.reply(request, c.get('requestId'));
      } else {
        const key = IdempotencyKeySchema.safeParse(rawKey);
        if (!key.success) {
          return c.json(errorBody('INVALID_REQUEST', `${IDEMPOTENCY_HEADER} must be 8-128 characters of A-Z a-z 0-9 _ -.`), 400);
        }
        try {
          // A retry of a running request waits for it; a retry of a finished
          // one gets the stored reply. Neither starts another generation.
          // Keys are scoped per user, so two accounts can never collide.
          const scopedKey = auth ? `${auth.userId}:${key.data}` : key.data;
          const { value, replayed } = await idempotency.run(scopedKey, fingerprint, () =>
            chatService.reply(request, c.get('requestId')),
          );
          result = value;
          if (replayed) c.header('Idempotent-Replayed', 'true');
        } catch (error) {
          if (error instanceof IdempotencyConflictError) {
            return c.json(errorBody('IDEMPOTENCY_KEY_REUSED', error.message), 409);
          }
          throw error;
        }
      }

      const { reply, safety } = result;
      return c.json<ChatSuccessResponse>({ ok: true, data: { reply, safety } });
    },
  );

  return routes;
}
