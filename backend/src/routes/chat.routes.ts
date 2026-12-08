import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';

import { errorBody } from '../middleware/error-handler.js';
import type { ChatService } from '../services/chat.service.js';
import type { AppEnv } from '../types/app.types.js';
import type { ChatRequest, ChatSuccessResponse } from '../types/chat.types.js';

// Note: no .trim() / transforms on `message` or `history` content. The
// message is passed to the model exactly as the user wrote it.
const nonBlank = (max: number) =>
  z.string().max(max).refine((s) => s.trim().length > 0, 'Must not be empty');

const optionalText = (max: number) => z.string().max(max).optional();

export const CharacterProfileSchema = z.object({
  name: nonBlank(60),
  gender: optionalText(40),
  bio: optionalText(2000),
  personality: optionalText(2000),
  // Accept a single string or a list for convenience; normalize to a list.
  styleRules: z
    .union([z.string().max(2000), z.array(z.string().max(500)).max(30)])
    .optional()
    .transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : [v]).filter((r) => r.trim()))),
  userNickname: optionalText(60),
  additionalInstructions: optionalText(4000),
});

export const ChatRequestSchema = z.object({
  message: nonBlank(4000),
  character: CharacterProfileSchema,
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      }),
    )
    .max(200)
    .default([]),
  locale: z.string().min(2).max(20).optional(),
});

export function createChatRoutes(chatService: ChatService) {
  const routes = new Hono<AppEnv>();

  routes.post(
    '/',
    zValidator('json', ChatRequestSchema, (result, c) => {
      if (!result.success) {
        return c.json(
          errorBody('INVALID_REQUEST', 'The request body is invalid.', {
            details: result.error.issues.map((issue) => ({
              path: issue.path.join('.') || '(body)',
              message: issue.message,
            })),
          }),
          400,
        );
      }
    }),
    async (c) => {
      const body = c.req.valid('json');
      const request: ChatRequest = {
        message: body.message,
        character: body.character,
        history: body.history,
        ...(body.locale ? { locale: body.locale } : {}),
      };
      if (request.locale) c.set('chatLocale', request.locale);

      const { reply, classification } = await chatService.reply(request, c.get('requestId'));

      return c.json<ChatSuccessResponse>({
        ok: true,
        data: { reply, safety: { categories: classification.categories } },
      });
    },
  );

  return routes;
}
