import { z } from 'zod';

// Note: no .trim() / transforms on `message` or `history` content. The
// message is passed to the model exactly as the user wrote it.
const nonBlank = (max: number) =>
  z
    .string()
    .min(1, 'Must not be empty')
    .max(max)
    .refine((s) => s.trim().length > 0, 'Must not be empty');

const optionalText = (max: number) => z.string().max(max).optional();

export const CharacterProfileSchema = z
  .object({
    name: nonBlank(60).meta({
      description: 'Character display name (used to expand {{char}} placeholders).',
      example: 'Mochi',
    }),
    gender: optionalText(40).meta({
      description: 'Optional character gender label.',
      example: 'female',
    }),
    // Same limits as the Bot Profile page and the Character CHECK.
    bio: optionalText(800).meta({
      description: 'Character bio / backstory. Supports {{char}} and {{user}} placeholders.',
      example: '{{char}} is a tiny pink chibi who adores {{user}}.',
    }),
    personality: optionalText(500).meta({
      description: 'Character personality traits. Supports {{char}} and {{user}} placeholders.',
      example: 'Playful, affectionate, a little dramatic.',
    }),
    // Accept a single string or a list for convenience; normalize to a list.
    styleRules: z
      .union([z.string().max(2000), z.array(z.string().max(500)).max(30)])
      .optional()
      .transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : [v]).filter((r) => r.trim())))
      .meta({
        description:
          'Writing style rules (tone, pet names, emoticons). Accepts a single string or an array of strings.',
        example: ["Call {{user}} 'Bun'", 'Use cute emoticons'],
      }),
    userNickname: optionalText(60).meta({
      description: 'What the character calls the user (expands {{user}}; defaults to "you").',
      example: 'Bun',
    }),
    additionalInstructions: optionalText(4000).meta({
      description: 'User-written custom instructions (lowest priority in the prompt hierarchy).',
      example: 'Loves strawberry milk.',
    }),
  })
  .meta({
    id: 'CharacterProfile',
    description: 'Character profile sent with each chat request.',
  });

export const ChatTurnSchema = z
  .object({
    role: z.enum(['user', 'assistant']).meta({
      description: 'Speaker role for this historical turn.',
      example: 'user',
    }),
    content: z.string().max(8000).meta({
      description: 'Message text of this turn.',
      example: 'hey',
    }),
  })
  .meta({
    id: 'ChatTurn',
    description: 'One previous message in the conversation.',
  });

export const ChatRequestSchema = z
  .object({
    message: nonBlank(4000).meta({
      description: 'Current user message (1–4000 chars). Forwarded to the AI model byte-for-byte.',
      example: 'Hi Mochi! I had pancakes today.',
    }),
    // Ignored by the server: /api/chat requires authentication and always uses
    // the saved Bot Profile from the database. Kept optional for client
    // compatibility.
    character: CharacterProfileSchema.optional().meta({
      description:
        'Optional character payload (ignored; the server always uses the authenticated user’s saved Bot Profile).',
    }),
    history: z
      .array(ChatTurnSchema)
      .max(200)
      .default([])
      .meta({
        description: 'Previous conversation turns, oldest first, excluding `message`.',
        example: [
          { role: 'user', content: 'hey' },
          { role: 'assistant', content: 'Bun!! hi hi~' },
        ],
      }),
    locale: z
      .string()
      .min(2)
      .max(20)
      .optional()
      .meta({
        description: 'BCP-47 locale tag used to select regional crisis contacts (e.g. "id", "id-ID").',
        example: 'id',
      }),
  })
  .meta({
    id: 'ChatRequest',
    description: 'Request payload for POST /api/chat.',
  });

export const MessageCategorySchema = z.enum(['normal', 'safety_sensitive', 'potentially_disallowed']).meta({
  id: 'MessageCategory',
  description: 'Safety classification category assigned to a message.',
});

export const CrisisContactSchema = z
  .object({
    id: z.string().meta({ example: 'id-lisa' }),
    label: z.string().meta({ example: 'LISA Suicide Prevention Helpline (Bahasa Indonesia)' }),
    value: z.string().meta({
      description: 'Phone number formatted for display.',
      example: '+62 811 3855 472',
    }),
    dial: z.string().meta({
      description: 'Dialable string suitable for a `tel:` URI (digits with optional leading `+`).',
      example: '+628113855472',
    }),
    kind: z.enum(['crisis_line', 'emergency']),
  })
  .meta({
    id: 'CrisisContact',
    description: 'A regional crisis or emergency contact the client can display and dial.',
  });

export const CrisisResourcesSchema = z
  .object({
    locale: z.string().meta({ example: 'id' }),
    region: z.string().meta({ example: 'Indonesia' }),
    contacts: z.array(CrisisContactSchema).meta({
      description: 'Contacts permitted by server configuration (may be empty if none are verified/enabled).',
    }),
    emergencyGuidance: z.string().meta({
      description: 'Guidance shown to users who may be in immediate danger.',
      example:
        'If you are in immediate danger, call 119 or your local emergency number now, or go to the nearest hospital emergency room.',
    }),
  })
  .meta({
    id: 'CrisisResources',
    description: 'Regional crisis support contacts and emergency guidance.',
  });

export const SafetyInfoSchema = z
  .object({
    categories: z.array(MessageCategorySchema).min(1).meta({
      description: 'One or more classification categories assigned to this request.',
      example: ['normal'],
    }),
    safetyBehaviorApplied: z.boolean().meta({
      description: 'Whether the SAFETY BEHAVIOR prompt layer was added.',
      example: false,
    }),
    contentSafetyApplied: z.boolean().meta({
      description: 'Whether the CONTENT SAFETY prompt layer was added.',
      example: false,
    }),
    showCrisisResources: z.boolean().meta({
      description: 'Whether the client should display `crisisResources` alongside the reply.',
      example: false,
    }),
    crisisResources: CrisisResourcesSchema.nullable().meta({
      description: 'Non-null if and only if `showCrisisResources` is true.',
    }),
  })
  .meta({
    id: 'SafetyInfo',
    description: 'Structured safety metadata. Clients must branch on these fields rather than reply text.',
  });

export const ChatSuccessResponseSchema = z
  .object({
    ok: z.literal(true),
    data: z.object({
      reply: z.string().meta({
        description: "The companion's reply. Always displayed regardless of `safety`.",
        example: 'Bun!! Pancakes sound yummy~ save one for Mochi!',
      }),
      safety: SafetyInfoSchema,
    }),
  })
  .meta({
    id: 'ChatSuccessResponse',
    description: 'Successful chat reply and safety metadata.',
  });

export const ErrorCodeSchema = z
  .enum([
    'INVALID_REQUEST',
    'IDEMPOTENCY_KEY_REUSED',
    'NOT_FOUND',
    'PAYLOAD_TOO_LARGE',
    'TOO_MANY_REQUESTS',
    'AI_TIMEOUT',
    'AI_PROVIDER_ERROR',
    'INTERNAL_ERROR',
    'UNAUTHORIZED',
    'INVALID_CREDENTIALS',
    'WRONG_PASSWORD',
    'TOO_MANY_ATTEMPTS',
    'USERNAME_TAKEN',
    'EMAIL_TAKEN',
    'SERVICE_UNAVAILABLE',
  ])
  .meta({
    id: 'ErrorCode',
    description: 'Machine-readable API error code.',
  });

export const ValidationErrorDetailSchema = z
  .object({
    path: z.string().meta({
      description: 'Dot-delimited field path, or "(body)" for root-level issues.',
      example: 'message',
    }),
    message: z.string().meta({
      description: 'Human-readable validation failure reason.',
      example: 'Must not be empty',
    }),
  })
  .meta({
    id: 'ValidationErrorDetail',
    description: 'Field-level validation error entry.',
  });

export const SupportFallbackSchema = z
  .object({
    message: z.string().meta({
      description: 'Supportive fallback message shown when AI generation fails on a safety-sensitive request.',
    }),
    crisisResources: CrisisResourcesSchema,
  })
  .meta({
    id: 'SupportFallback',
    description: 'Present only when AI generation fails on a safety-sensitive message.',
  });

export const ChatErrorResponseSchema = z
  .object({
    ok: z.literal(false),
    error: z.object({
      code: ErrorCodeSchema,
      message: z.string().meta({
        description: 'Client-safe error message (never exposes secrets or stack traces).',
        example: 'The request body is invalid.',
      }),
      details: z.array(ValidationErrorDetailSchema).optional().meta({
        description: 'Field-level validation errors (present for INVALID_REQUEST body failures).',
      }),
    }),
    supportFallback: SupportFallbackSchema.optional(),
  })
  .meta({
    id: 'ChatErrorResponse',
    description: 'Standard error response envelope.',
  });

export const HealthResponseSchema = z
  .object({
    ok: z.literal(true),
    service: z.literal('mobpet-backend'),
    uptimeS: z.number().int().nonnegative().meta({
      description: 'Process uptime in seconds.',
      example: 42,
    }),
    database: z.enum(['up', 'down', 'not_configured']).meta({
      description: 'Optional PostgreSQL readiness probe status.',
      example: 'not_configured',
    }),
  })
  .meta({
    id: 'HealthResponse',
    description: 'Liveness status and optional database readiness.',
  });
