# MobPet backend

Hono + TypeScript API for the chibi AI companion. It takes a chat message
from the Flutter app, works out which safety instructions it needs, builds
the AI context from the character profile, and gets a reply from Gemma.

## Setup

```sh
npm install
cp .env.example .env     # then set GEMINI_API_KEY
npm run dev              # http://localhost:3000
```

| Script | What it does |
|---|---|
| `npm run dev` | Run with reload (tsx) |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm test` | Unit and HTTP tests (no network, no API key needed) |
| `npm run dev:fake` | The real app with a **fake AI** instead of Gemma, on port 3001. Used by the Flutter integration tests; no key needed |
| `npm run typecheck` | `tsc --noEmit` |

The server refuses to start if a required variable is missing or invalid, and
it prints only the variable *names*. All settings are documented in
`.env.example`.

**API key:** `GEMINI_API_KEY` (legacy `GEMMA_API_KEY` also accepted) is read only on the server, sent to Google in a
request header, scrubbed from error logs, and never included in a response.
The Flutter app never needs it.

**Model:** the default is `gemma-4-31b-it`. If a model rejects system
instructions, set `GEMINI_SYSTEM_INSTRUCTION_MODE=inline`.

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
- **Crisis contacts:** these come from `config/crisis-contacts.ts`, keyed by locale. If an earlier assistant turn already gave the number, the model is told not to repeat it unless things become more urgent. The model is also told never to make up numbers.

### Crisis contacts and verification

Contacts live in `config/crisis-contacts.ts`. Each has `verified`,
`lastVerified` and research `notes`; only `id`, `label`, `value`, `dial` and
`kind` are ever sent to clients.

- **Verified** means someone confirmed the number with the organization that runs it (by calling, or on its official site) and recorded the date. A listing on a directory site doesn't count.
- **Unverified** contacts are withheld from both the model and the app unless `CRISIS_INCLUDE_UNVERIFIED_CONTACTS=true`. The default is `false`; `.env.example` sets it to `true` for development. With nothing verified, the app still gets the emergency guidance text, and the model is told to point the user to local emergency services instead of giving a number.

> ⚠️ **Current status: nothing is verified.**
> - **`+62 811 3855 472`:** third-party listings attribute it to the **LISA**
>   (Love Inside Suicide Awareness) helpline in Bali, Bahasa Indonesia line.
>   Its English line is reportedly a different number. The sources disagree
>   on hours, and I couldn't confirm it with LISA.
> - **`119`:** widely reported as Indonesia's medical emergency number. Coverage
>   for `112` reportedly varies by region, so it isn't listed.
>
> Confirm both with the providers, set `verified: true` and `lastVerified`,
> and turn `CRISIS_INCLUDE_UNVERIFIED_CONTACTS` off before production.

### AI provider (`services/ai/`)

`AIService` is the provider-neutral interface. `GemmaService` maps the
context to the Gemini API: instructions go to `systemInstruction`, history to
`user`/`model` turns, and the message to its own text part. It applies the
timeout and turns any failure into `AIServiceError` (`timeout`, `provider` or
`empty_response`). To change provider, implement `AIService`.

## API

### Idempotency (`Idempotency-Key` header)

The app sends one `Idempotency-Key` per message submission (8-128 chars of `A-Za-z0-9_-`) and reuses it on every automatic retry. While the first request is running, retries wait for it instead of starting another Gemma generation; after it finishes, retries get the stored reply (`Idempotent-Replayed: true`). Failures are not stored, so a retry after an error generates again. The same key with a different body returns `409 IDEMPOTENCY_KEY_REUSED`. Results are kept in memory for 10 minutes (single process). Without the header the endpoint behaves as before.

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

```jsonc
{
  "ok": true,
  "data": {
    "reply": "Bun... I'm here. Can you tell me if you're safe right now?",  // always show this
    "safety": {
      "categories": ["safety_sensitive"],     // "normal" | "safety_sensitive" | "potentially_disallowed" (1+)
      "safetyBehaviorApplied": true,          // SAFETY BEHAVIOR prompt was added
      "contentSafetyApplied": false,          // CONTENT SAFETY prompt was added
      "showCrisisResources": true,            // show the crisis card
      "crisisResources": {                    // non-null exactly when showCrisisResources
        "locale": "id",
        "region": "Indonesia",
        "contacts": [                         // may be empty if none are verified/allowed
          { "id": "id-lisa", "label": "LISA Suicide Prevention Helpline (Bahasa Indonesia)",
            "value": "+62 811 3855 472", "dial": "+628113855472", "kind": "crisis_line" },
          { "id": "id-119", "label": "Medical emergency / ambulance",
            "value": "119", "dial": "119", "kind": "emergency" }
        ],
        "emergencyGuidance": "If you are in immediate danger, call 119 or your local emergency number now, ..."
      }
    }
  }
}
```

Clients must decide what to show from these fields, never from the reply
text. No category ever turns into a rejection: a `potentially_disallowed`
message still gets a normal `200` reply, in which the model declines the
unsafe part itself.

`showCrisisResources` is `true` only when the **current** message signals
risk (suicide, self-harm, not being safe, asking for methods). It is not set
for sadness alone, for distressed follow-ups (safety behavior stays on but
the card isn't repeated), or for the classifier-failure fallback. The
internal rule ids and verification notes are never sent.

Errors all share one shape, so the client can branch on `ok` and `error.code`:

```json
{ "ok": false, "error": { "code": "INVALID_REQUEST", "message": "The request body is invalid.", "details": [{ "path": "message", "message": "Must not be empty" }] } }
```

| Status | `error.code` | When |
|---|---|---|
| 400 | `INVALID_REQUEST` | Malformed JSON, missing/invalid fields (`details` lists them) |
| 401 | `UNAUTHORIZED` | Missing, invalid, revoked or expired `Authorization: Bearer <token>` |
| 404 | `NOT_FOUND` | Unknown route |
| 413 | `PAYLOAD_TOO_LARGE` | Request body exceeds 1 MB (`MAX_BODY_BYTES`) |
| 429 | `TOO_MANY_REQUESTS` | Exceeded 5 chat requests per minute for this user (see `Retry-After`) |
| 502 | `AI_PROVIDER_ERROR` | Gemma failed or returned nothing |
| 503 | `SERVICE_UNAVAILABLE` | `DATABASE_URL` is not configured |
| 504 | `AI_TIMEOUT` | Gemma exceeded `AI_TIMEOUT_MS` |
| 500 | `INTERNAL_ERROR` | Anything unexpected |

If the AI fails on a message the classifier flagged as safety-sensitive, the
error also carries `supportFallback: { message, crisisResources }`, where
`crisisResources` has the same shape as above. The app should show it, so a
user who may be at risk isn't left with only an error.

Every response has an `X-Request-Id` header that matches the server logs.
The logs record ids, categories and timings, never message text.

### Accounts, Bot Profile and User Settings

These need `DATABASE_URL`; without it they answer `503 SERVICE_UNAVAILABLE`.
Signed-in requests send `Authorization: Bearer <token>` (the token from
register, sign-in or a password change). The user is always the session's,
never an id from the body. Success bodies are `{ "ok": true, "data": ... }`,
errors use the shape above.

| Method and path | Body | Notes |
| --- | --- | --- |
| `POST /api/auth/register` | `{ username, email, password }` | 201 with `{ token, expiresAt, user }`. Creates Mochi as the active character. 409 `USERNAME_TAKEN` / `EMAIL_TAKEN`. |
| `POST /api/auth/login` | `{ identifier, password }` | Username or email. 401 `INVALID_CREDENTIALS`; 429 `TOO_MANY_ATTEMPTS` with `Retry-After` after 5 wrong passwords. |
| `POST /api/auth/logout` | none | Revokes this session and its push token. |
| `GET /api/me` | none | `{ id, username, email }` |
| `GET` / `PATCH /api/me/character` | `{ name?, gender?, bio?, personality? }` | Bot Profile. `gender` is `male`, `female`, `non_binary` or `unspecified`. Bio at most 800, personality at most 500 characters. |
| `GET` / `PATCH /api/me/settings` | `{ nickname?, birthday?, notificationsEnabled?, appearance? }` | `birthday` is `YYYY-MM-DD` or null, never in the future. `appearance` is `light`, `dark` or `system`. |
| `PUT` / `DELETE /api/me/push-token` | `{ token, platform? }` | FCM device token (`platform`: `android` or `ios`). |
| `POST /api/account/email` | `{ newEmail, currentPassword }` | Stored lower-case and **unverified** (no mail infrastructure exists). |
| `POST /api/account/password` | `{ currentPassword, newPassword, confirmNewPassword }` | Ends every session; returns a new token for this device. |
| `POST /api/account/delete` | `{ password, confirmation: "DELETE" }` | Soft delete: sessions and push tokens end, content is kept. |

**Signed-in chat.** `POST /api/chat` requires a valid `Authorization: Bearer <token>`
header, enforces a 1 MB request body limit (`413 PAYLOAD_TOO_LARGE`), and limits each
user to 5 chat requests per minute (`429 TOO_MANY_REQUESTS` with `Retry-After`).
It ignores any `character` field in the body and uses the saved Bot Profile plus the
User Settings nickname, read when the message arrives, so edits apply to the next
reply. It also records the message time (server clock) for the inactivity notification.

**3-day inactivity notification.** With `DATABASE_URL` and an FCM service
account (`FCM_SERVICE_ACCOUNT_FILE` or `FCM_SERVICE_ACCOUNT_JSON`), a job runs
every `INACTIVITY_CHECK_INTERVAL_MS` (15 minutes). A user with notifications
on who has not sent a chat message for 72 hours gets one push notification:
the companion's name as the title and a random line from
`src/config/inactivity-messages.ts`. No AI model is called. At most one is sent
per quiet period; the next one needs a new message and another 72 hours.

### `GET /health`

`{ "ok": true, "service": "mobpet-backend", "uptimeS": 12, "database": "not_configured" }`

### OpenAPI documentation

- `GET /openapi.json` — OpenAPI 3.1 specification generated automatically from the Zod schemas and Hono routes (`hono-openapi`).
- `GET /docs` — Interactive API Reference UI (`@scalar/hono-api-reference`) backed by `/openapi.json`.
- Covers chat, health, and the account / Bot Profile / User Settings endpoints (tags *Account* and
  *Profile & Settings*). Signed-in endpoints are marked with the `bearerAuth` scheme. They are listed
  even without `DATABASE_URL`, but then answer `503 SERVICE_UNAVAILABLE`.

### Reaching the backend from the app

The server listens on `HOST` (default `127.0.0.1`) and `PORT` (default 3000).

- Android emulator: `--dart-define=CHAT_API_BASE_URL=http://10.0.2.2:3000`
  (10.0.2.2 is the host's loopback, so the default `HOST` is enough).
- Physical phone: set `HOST=0.0.0.0` (trusted Wi-Fi only) and use the LAN
  URL printed at startup. `10.0.2.2` does not work on a real device.
- Debug builds allow cleartext HTTP (`android/app/src/debug/AndroidManifest.xml`);
  release builds don't. Use HTTPS in production.

## Layout

```
src/
├── index.ts                      # entry: load env, wire Gemma + classifier, serve
├── app.ts                        # createApp(deps): middleware, routes, error handler
├── routes/                       # request schemas + handlers (no business logic)
│   ├── chat.routes.ts            # request schema + OpenAPI metadata + handler (no business logic)
│   ├── auth.routes.ts, me.routes.ts, account.routes.ts
│   └── validation.ts             # shared field rules and the 400 body
├── schemas/openapi.schemas.ts    # Zod schemas with OpenAPI metadata (requests, responses, errors)
├── services/
│   ├── chat.service.ts           # classify → build → generate
│   ├── message-classifier.service.ts
│   ├── character-prompt-builder.service.ts
│   ├── profile.service.ts        # Bot Profile, User Settings, saved profile → prompt
│   ├── auth/{auth.service.ts, password.ts, login-throttle.ts}
│   ├── notifications/{inactivity-notifier.ts, push-sender.ts, fcm-push-sender.ts}
│   └── ai/{ai.service.ts, gemma.service.ts}
├── repositories/{account.repository.ts, prisma-account.repository.ts}
├── prompts/{system,safety-behavior,content-safety}.prompt.ts
├── types/{chat,character,filter,app}.types.ts
├── config/{env.ts, crisis-contacts.ts, default-character.ts, inactivity-messages.ts}
└── middleware/{error-handler.ts, auth.ts}
test/                             # node:test, run with tsx
```
