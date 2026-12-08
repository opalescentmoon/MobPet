# MobPet backend

Hono + TypeScript API for the chibi AI companion. It takes a chat message
from the Flutter app, works out which safety instructions it needs, builds
the AI context from the character profile, and gets a reply from Gemma.

## Setup

```sh
npm install
cp .env.example .env     # then set GEMMA_API_KEY
npm run dev              # http://localhost:3000
```

| Script | What it does |
|---|---|
| `npm run dev` | Run with reload (tsx) |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm test` | Unit and HTTP tests (no network, no API key needed) |
| `npm run typecheck` | `tsc --noEmit` |

The server refuses to start if a required variable is missing or invalid, and
it prints only the variable *names*. All settings are documented in
`.env.example`.

**API key:** `GEMMA_API_KEY` is read only on the server, sent to Google in a
request header, scrubbed from error logs, and never included in a response.
The Flutter app never needs it.

**Model:** the default is `gemma-4-31b-it`. If a model rejects system
instructions, set `GEMMA_SYSTEM_INSTRUCTION_MODE=inline`.

## Message-processing flow

```
Flutter ──POST /api/chat──▶ Hono route (chat.routes.ts)
                              │ 1. validate body (zod) ── invalid ─▶ 400 INVALID_REQUEST
                              ▼
                           ChatService (chat.service.ts)
                              │ 2. classify message (+ recent history)
                              │      FailSafeClassifier ─ error/timeout ─▶ conservative fallback
                              │ 3. build AIContext (CharacterPromptBuilder)
                              │ 4. generate (AIService → GemmaService)
                              ▼
                           200 { ok, data: { reply, safety } }   or   502/504 error
```

**No message is ever rejected because of how it was classified.** The
classification only decides which extra instructions are added. The
original message always goes to Gemma, byte for byte: no trimming,
placeholder filling or sanitizing.

### Classification (`services/message-classifier.service.ts`)

| Category | Meaning | Added to context |
|---|---|---|
| `normal` | Nothing detected | nothing extra |
| `safety_sensitive` | Distress, hopelessness, self-harm, suicide, not being safe | SAFETY BEHAVIOR prompt |
| `potentially_disallowed` | Asking for content the app must not provide | CONTENT SAFETY prompt |

- **Multiple categories:** a message can be in both flagged categories, and then both prompts are added. For example, "I can't go on. How many pills to overdose?" gets both.
- **Topic mentions:** disallowed rules need request phrasing ("how do I make a bomb"). Mentioning a topic ("a movie about a bomb squad") isn't flagged.
- **Follow-up replies:** safety behavior stays on for the 2 user turns after distress. A follow-up like "idk" carries no keywords, so it would otherwise drop the safety behavior. Once that window passes, the character goes back to normal on its own.
- **Failure handling:** `FailSafeClassifier` wraps the classifier. If it throws, times out (`CLASSIFIER_TIMEOUT_MS`) or returns garbage, the result is *both* categories. The message is never dropped or treated as safe.

> ⚠️ `PlaceholderMessageClassifier` is a demonstration. Regex matching misses
> paraphrases, typos, slang, most languages and context, and it sometimes
> flags harmless text. It is **not** content moderation. Replace it with a
> real classifier (moderation API or classifier model) by implementing
> `MessageClassifier` and passing it to `createApp()`. The always-on core
> policy in the system prompt is a baseline for what the classifier misses,
> not a replacement for it.

### Prompt construction (`services/character-prompt-builder.service.ts`)

The system instruction is assembled in priority order, and the model is told
that higher sections win:

1. Application instructions + core safety policy (`prompts/system.prompt.ts`, always)
2. SAFETY BEHAVIOR (`prompts/safety-behavior.prompt.ts`, when flagged)
3. CONTENT SAFETY (`prompts/content-safety.prompt.ts`, when flagged)
4. Character identity & personality (name, gender, bio, personality, nickname)
5. Character style rules (with a "skip teasing/drama" note when safety applies)
6. User-written custom instructions (marked as lowest priority)
7. A closing reminder of active safety layers

Conversation history and the user's message are sent as separate turns, not
pasted into the instruction text.

- **Placeholders:** `{{char}}` and `{{user}}` are filled in the profile and the prompts, never in the user's message.
- **Per-request only:** safety layers apply to the current request. The profile is never modified.
- **Crisis contacts:** these come from `config/crisis-contacts.ts`, keyed by locale. If an earlier assistant turn already gave the number, the model is told not to repeat it unless things become more urgent.

> ⚠️ The Indonesian contact `+62 811 3855 472` is marked `verified: false`,
> and the server warns about it at startup. Verify it before production.

### AI provider (`services/ai/`)

`AIService` is the provider-neutral interface. `GemmaService` maps the
context to the Gemini API: instructions go to `systemInstruction`, history to
`user`/`model` turns, and the message to its own text part. It applies the
timeout and turns any failure into `AIServiceError` (`timeout`, `provider` or
`empty_response`). To change provider, implement `AIService`.

## API

### `POST /api/chat`

Request:

```jsonc
{
  "message": "I had a rough day...",          // required, 1–4000 chars, sent as-is
  "character": {
    "name": "Mochi",                          // required
    "gender": "female",                       // optional
    "bio": "{{char}} is a tiny pink chibi who adores {{user}}.",
    "personality": "Playful, affectionate, a little dramatic.",
    "styleRules": ["Call {{user}} 'Bun'", "Use cute emoticons"], // string or string[]
    "userNickname": "Bun",
    "additionalInstructions": "Loves strawberry milk."
  },
  "history": [                                // optional, oldest first, excludes `message`
    { "role": "user", "content": "hey" },
    { "role": "assistant", "content": "Bun!! hi hi~" }
  ],
  "locale": "id"                              // optional, picks crisis contacts
}
```

Success (`200`):

```json
{ "ok": true, "data": { "reply": "Oh Bun... come sit with me. What happened?", "safety": { "categories": ["normal"] } } }
```

`safety.categories` is informational. The internal rule ids are never sent.

Errors all share one shape, so the client can branch on `ok` and `error.code`:

```json
{ "ok": false, "error": { "code": "INVALID_REQUEST", "message": "The request body is invalid.", "details": [{ "path": "message", "message": "Must not be empty" }] } }
```

| Status | `error.code` | When |
|---|---|---|
| 400 | `INVALID_REQUEST` | Malformed JSON, missing/invalid fields (`details` lists them) |
| 404 | `NOT_FOUND` | Unknown route |
| 502 | `AI_PROVIDER_ERROR` | Gemma failed or returned nothing |
| 504 | `AI_TIMEOUT` | Gemma exceeded `AI_TIMEOUT_MS` |
| 500 | `INTERNAL_ERROR` | Anything unexpected |

If the AI fails on a message the classifier flagged as safety-sensitive, the
error also carries `supportFallback: { message, contacts[] }`. The app
should show this, so a user who may be at risk isn't left with only an error.

Every response has an `X-Request-Id` header that matches the server logs.
The logs record ids, categories and timings, never message text.

### `GET /health`

`{ "ok": true }`

## Layout

```
src/
├── index.ts                      # entry: load env, wire Gemma + classifier, serve
├── app.ts                        # createApp(deps): middleware, routes, error handler
├── routes/chat.routes.ts         # request schema + handler (no business logic)
├── services/
│   ├── chat.service.ts           # classify → build → generate
│   ├── message-classifier.service.ts
│   ├── character-prompt-builder.service.ts
│   └── ai/{ai.service.ts, gemma.service.ts}
├── prompts/{system,safety-behavior,content-safety}.prompt.ts
├── types/{chat,character,filter,app}.types.ts
├── config/{env.ts, crisis-contacts.ts}
└── middleware/error-handler.ts
test/                             # node:test, run with tsx
```
