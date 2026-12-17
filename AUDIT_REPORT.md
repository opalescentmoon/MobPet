# MobPet pre-implementation audit

Date: 2026-12-17. Scope: `mobile/` (Flutter), `backend/` (Hono + TypeScript), PostgreSQL with Prisma ORM 8.

This is an audit and test exercise. **No production code was changed.** The only files added are 6 test files (5 backend, 1 Flutter) and this report. Every PASS below cites a command that was run in this session (section 9). Documentation was used only to find things to check, never as evidence.

Status words: **PASS** implemented and verified. **PARTIAL** implemented but incomplete or incompletely tested. **NOT IMPLEMENTED** does not exist yet. **NEEDS REVIEW** not enough evidence, or it needs your decision.

---

## 1. Overall readiness summary

| # | Area | Status | One line |
|---|---|---|---|
| 1 | Database schema consistency | **PASS** | A database built from the migrations is identical to `mobpet_dev`; contract, migrations, docs and tests agree. |
| 2 | Flutter / backend API contract | **PARTIAL** | The chat contract is verified end to end against a fake-AI backend. One latent bug (`styleRules`), one open question (locale `id`), and no contract yet for auth or characters. |
| 3 | Authentication security readiness | **NOT IMPLEMENTED** | The schema is ready. No hashing library, sessions, login throttle or middleware exist. The reset design has a takeover risk you must accept or change. |
| 4 | Character and resource ownership isolation | **PARTIAL** | Write isolation is enforced and tested in the database. Read isolation does not exist, and uploaded images are not ownership-checked. |
| 5 | Chat reliability and idempotency | **PARTIAL** | The live in-memory path is well tested. The database store is tested but not wired in, and it lacks one behaviour the live path has. |
| 6 | Error handling (backend and Flutter) | **PARTIAL** | Error shape and Flutter handling are good. No request-body limit; Flutter shows the same "try again" text for permanent errors. |
| 7 | Character appearance and wardrobe assets | **PARTIAL** | Metadata tables exist. No rendering model, storage service, upload, overlay or real asset files. |
| 8 | Fresh migration and recovery | **PASS** | Fresh apply, no-op re-run, failed-migration atomicity and dump/restore were all verified on new databases. |

**Bottom line:** the foundation (schema, chat retry/cancel/idempotency, safety) is solid and well tested. It is **safe to start the authentication work**, but three things should be decided or fixed first (section 10). Persistent chat should wait until authentication exists and one store behaviour is settled.

**Not done in this audit (so not claimed):** no real Gemini call, no run on an Android emulator or physical device, no iOS build, no load test. The Flutter integration test ran against the backend's **fake AI** (`npm run dev:fake`), not Gemini.

---

## 2. Findings per area

### 2.1 Database schema consistency: PASS

**Implemented:** 22 tables, 13 enums (text + CHECK), 38 foreign keys (15 composite), 53 CHECK constraints, 91 indexes. Five migrations (`init_schema`, `generation_lease_token`, `text_only_slots_username`, `email_at_password_reset_lock`, `password_reset_lock_until`).

**Verified:**
- A new database `mobpet_audit_fresh` built from `migrations/` has a `pg_dump --schema-only` **identical** to `mobpet_dev` (1,634 lines, no differences). Counts match: 22 / 38 / 53 / 91.
- `prisma db verify` matches the contract on `mobpet_dev`, scratch and the fresh database. `migration check` passes.
- `db-schema.integration.test.ts` compares the live database with `docs/database.md` (tables, all 15 composite keys both ways, delete policies, CHECK names).

**Tested before this audit:** ownership composite keys, GenerationRequest rules, 3-character slots, username and email rules, reset counter, wardrobe slot fit, crisis contact evidence.

**Added by this audit:** `db-check-coverage.integration.test.ts` (6 tests). A scan of the live constraint names against the tests found named CHECKs that no test asserted: `character_name_not_blank`, `character_template_name_not_blank`, `outfit_name_not_blank`, `memory_content_not_blank`, `memory_source_message_type`, `memory_source_conversation_type`, `media_asset_dimensions`, `prompt_version_positive`, `session_expires_after_created`, and the six "no NULL element" checks on array columns (`Character.styleRules`, `CharacterTemplate.defaultStyleRules`, `CharacterPromptVersion.styleRulesSnapshot`, `Message.safetyCategories`, `SafetyEvent.categories`, `SafetyEvent.actionsTaken`). Each now has a test that breaks exactly that rule. (The first scan missed `CharacterPromptVersion_styleRulesSnapshot_elem_not_nul…` because PostgreSQL cuts constraint names at 63 characters; that one is covered too.)

**Not asserted one by one:** the 14 enum CHECKs (`*_check_<hash>`, for example `Message_role_check`). They are verified as a group by `prisma db verify` (the live schema equals the contract) and a few are hit by other tests (GenerationRequest status, SafetyEvent actions, outfit slots).

**Not tested:** a down-migration (rollback). `db migrate --to <dir>^` exists but was not exercised. NEEDS REVIEW if you want rollback as a feature.

**Notes:**
- `contract emit` prints `CONTRACT.REQUIRED_CAPABILITIES_NOT_LISTED`. It is harmless now and Prisma says a future version requires the list.
- Prisma 8 is a release candidate (`prisma 8.0.0-rc.43`, `@prisma/orm-postgres 8.0.0-rc.28`). Pin it and expect changes.
- The database has no limit on `Message.content` length, no format CHECK on `idempotencyKey`, and no format CHECK on `passwordHash`. The API (or the future auth code) is the only guard for these.

### 2.2 Flutter and backend API contract: PARTIAL

**Implemented and verified (PASS):**
- `POST /api/chat` request and response shapes. `api_chat_service_test.dart` ("matches the backend schema and keeps the message unchanged", success, error and contract-violation groups) and the backend `chat.test.ts` agree.
- End to end: `mobile/test/integration/backend_integration_test.dart` ran **10 of 10 pass** against `npm run dev:fake` (real Hono app, real validation, classifier, prompt builder, safety metadata, error handling; fake AI).
- The Flutter request id (`req_<hex>_<128 random bits>`) satisfies the backend's `Idempotency-Key` format.
- Backend probes with `curl` against the fake server: malformed JSON gives 400 `INVALID_REQUEST`; a missing or wrong content type gives 400 with field details; a 4001-character message gives 400; a short key gives 400; a reused key with a different body gives 409 `IDEMPOTENCY_KEY_REUSED`; a replay gives 200 with `Idempotent-Replayed: true`; unknown routes and wrong methods give the standard 404 shape; AI failure gives a generic 502 with no internals.

**Bugs and inconsistencies:**
1. **`styleRules` does not round-trip (latent bug).** The API accepts one string of up to 2000 characters, stores it as one rule, but a list item may be only 500 characters. A character saved from the string form cannot be sent back as the list Flutter sends. This contradicts the "a stored character can always be sent back" claim in `contract.prisma` and `database.md`. Test: `api-contract.test.ts` (`todo`, fails today).
2. **Locale `id` (NEEDS REVIEW).** Flutter (`ApiChatService.locale`, `CHAT_LOCALE`) and the backend (`CRISIS_DEFAULT_LOCALE`) default to `id`, but the product is English only. The locale picks the **crisis-contact region**, not the UI language. Is Indonesia the intended region for crisis contacts?
3. **Names differ between the database and the API, with no mapping code yet:** `additionalPrompt` (DB) vs `additionalInstructions` (API); `USER`/`ASSISTANT` vs `user`/`assistant`; `CRISIS_LINE` vs `crisis_line`; `CrisisContact.countryCode` vs locale.
4. Flutter does not yet validate character fields against the 60 / 40 / 2000 / 4000 limits (no character form exists).
5. Flutter's `InputValidationFilter` allows 2000 characters, the backend 4000. That is fine (stricter), but the two numbers are unrelated.

**Not implemented (cannot be tested):** any auth, character, settings or conversation API, so there is no contract for them yet.

**Added by this audit:** `api-contract.test.ts` (2 passing, 2 `todo`), `api-db-parity.integration.test.ts` (9 passing): every character field and `styleRules` at the limit is accepted by **both** the API schema and the database, and at limit+1 is rejected by both.

### 2.3 Authentication security readiness: NOT IMPLEMENTED (schema: PARTIAL)

**What exists:** `User` (lower-case username and email, hash required, reset counter and wait), `Session` (`tokenHash` unique, `expiresAt`, `revokedAt`, expiry CHECK), `PasswordResetToken` (`tokenHash` unique, `usedAt`, `expiresAt`). Tested: username, email and reset rules, unique token hashes, cascade on user delete, the exact reset-wait SQL.

**What does not exist (verified by search):**
- No password-hashing library (`argon2` / `bcrypt` are not in `package.json`).
- No registration, login, logout, session middleware, or `userId` in the Hono context (`AppEnv` holds only `requestId`).
- No login throttle. The schema throttles wrong **emails during reset**; nothing throttles wrong **passwords at login**.
- No rate limiting, no CORS policy, no security headers.
- Flutter has `flutter_secure_storage` and `flutter_riverpod` in `pubspec.yaml` but neither is imported anywhere in `lib/`.
- `/api/chat` is **anonymous**: any caller that can reach the port can spend Gemini quota. It is protected today only because the server binds to `127.0.0.1` by default.

**Security concerns:** see section 6 (the reset takeover and the open Gemini endpoint are the two big ones).

### 2.4 Character and resource ownership isolation: PARTIAL

**Enforced and tested (PASS):** 15 composite foreign keys make cross-user **writes** impossible in the database: a conversation cannot use another user's character; a request, message, summary, memory or memory source cannot cross a user or conversation; an outfit and its items stay on one character; `UserSettings.activeCharacterId` must be the same user's character. Tests: `db-schema.integration.test.ts` and `generation-request.integration.test.ts` ("a user cannot start a request in another user's conversation, and nothing is left behind").

**Gaps:**
1. **Uploaded images are not ownership-checked (bug, MEDIUM).** `Character.avatarAssetId`, `CharacterAsset.assetId` and `User.avatarAssetId` are plain foreign keys to `MediaAsset(id)`. One user can point their character or profile at another user's image. Verified by `media-ownership-audit.integration.test.ts` (3 `todo` tests fail today; one passing test shows own and catalog images are accepted).
2. **Read isolation is NOT IMPLEMENTED.** There is no service layer. `GenerationRequestStore.get(id)` reads by `id` only (no user filter), and `get` / `findByKey` return `leaseToken`. `docs/database.md` section 3 and 14 already say this; there is no code that enforces it yet.
3. **Soft deletion is invisible to foreign keys.** A conversation can be created for a soft-deleted or archived character, and the active character can point to one. Documented, and the service layer must check it. Not testable until that layer exists.
4. HTTP-level authorization cannot be tested because there is no authentication.

### 2.5 Chat reliability and generation idempotency: PARTIAL

**Live path (in-memory) — PASS.** `idempotency.test.ts` (6 tests): retry after completion gets the stored reply; retry while running does not start a second generation; failures are not stored; different keys are independent; same key with another body gives 409; no key or a malformed key behaves as documented. Flutter (`retry_cancel_test.dart`, 20 tests): backoff 2, 4, 8, 16, 30, 30 seconds; the same request id on every retry; `Retry-After`; permanent errors stop; cancel during the request, during the wait and during a retry; late replies are dropped; a new message after cancel is a fresh submission. I also confirmed over HTTP that a replay returns `Idempotent-Replayed: true`.

**Database store — PARTIAL (tested, not wired in).** `generation-request.integration.test.ts` (20 tests): 8 concurrent claims give one winner; completion satisfies every CHECK; cancel-vs-complete race (25 rounds); lease recovery with an injected clock; lease-token fencing (a stale worker cannot complete). All 20 pass, including against the fresh database.

**Gaps and risks:**
1. **A failed request cannot be retried with the same key (bug for the future, HIGH for persistent chat).** The live path regenerates when a retry follows a failure. The store's `claim()` returns the request as `existing` (status `FAILED`) forever, but Flutter retries 5xx errors with the **same** key. Wiring the store in unchanged would break the retry behaviour you want preserved. Test: `persistent-chat-readiness.integration.test.ts` (`todo`, fails today).
2. **Manual retry would duplicate the user message** once messages are stored. After an error the user taps the message, and Flutter makes a **new** request id for it, so the store would save a second `USER` message while the screen shows one. Needs a design decision (reuse the key, or send a client message id). Not testable yet.
3. **Cancel stops only the HTTP call.** The backend does not pass an abort signal to Gemini, so a cancelled or fenced-out request still finishes and costs tokens. Known and documented.
4. **Retry cost amplification (by design, not recommended to change):** unlimited Flutter retries, each can trigger up to 3 Gemini attempts, and failures are not cached.
5. In-memory idempotency is lost on restart and works for one process only.
6. The message classifier is the **placeholder** (the server warns at startup) and the crisis contacts are marked unverified, so production moderation does not exist yet.
7. The store's `recoverExpired()` has no scheduler, and no route maps `IdempotencyKeyReusedError` or `leaseLost` to HTTP 409.

### 2.6 Backend and Flutter error handling: PARTIAL

**Backend (PASS):** every error uses `{ok:false, error:{code,message}}` plus an `X-Request-Id` header (new test); no stack traces or provider messages reach the client; the API key is redacted (`gemma.test.ts`, `chat.test.ts`); `/health` stays 200 when the database hangs (tested); `supportFallback` is attached for failures on a risky message.

**Flutter (PASS):** invalid JSON, an HTML error page from a proxy, a missing safety block, `showCrisisResources` without resources, timeouts, refused connections, unreachable hosts and DNS failures are all handled and tested; a missing avatar asset raises no error in the header (**new test** `avatar_fallback_test.dart`, 3 tests). A control test shows that a plain `Image` with the same missing asset *does* report an error in this test environment, so the header's silence is meaningful. The letter itself is not independent proof, because `CircleAvatar` always draws it.

**Gaps:**
1. **No request body limit (MEDIUM).** A 20 MB JSON body was accepted and answered 200 (reproduced with `curl`; the oversize `pad` field was parsed and ignored). Test: `api-contract.test.ts` (`todo`). There is also no rate limit.
2. **Permanent errors say "try again".** Flutter shows the same message for 400, 409, 413 and 5xx (`_errorText` only separates network, timeout and everything else), and only network errors, timeouts and statuses 408, 429, 500, 502, 503 and 504 are retried automatically. For a 400 or 409 the user is told to tap and retry something that can never succeed. (Tapping creates a new request id, so a 409 would not repeat, but a 400 would fail again.)
3. The backend never sends 429, 503 or `Retry-After`, so Flutter's `Retry-After` handling is unit tested but not exercised against the real backend.
4. No process-level `unhandledRejection` / `uncaughtException` handler in the backend and no `FlutterError.onError` / zone guard in Flutter (Node and Flutter defaults apply). Low.
5. Flutter retries a 500 `INTERNAL_ERROR` forever with 30-second waits. This follows the "no attempt limit" decision, but a deterministic server bug would loop until the user cancels.

### 2.7 Character appearance and wardrobe asset architecture: PARTIAL

**Implemented (metadata only):** `MediaAsset` (provider, key, mime, size, width, height, category), `Character.avatarAssetId`, `CharacterAsset` (AVATAR / EXPRESSION / FULL_BODY / REFERENCE, one primary per type), `ClothingItem.assetId`, `Outfit.thumbnailAssetId`, `OutfitItem` (slot fits category: tested), `EquippedOutfit`, `UserSettings.overlayEnabled` and `activeCharacterId` (tested).

**Flutter reality:** `Character.avatarAsset` is a **local bundled path** string. `assets/characters/` contains only `.gitkeep`, so the demo's `avatar_placeholder.png` does not exist; the header raises no error and shows the initial (tested with a control, section 2.6). Nothing maps a database `MediaAsset.storageKey` to a Flutter image.

**NOT IMPLEMENTED:** image upload and storage service (the database keeps only references, as designed); the download and caching path in Flutter; wardrobe and outfit screens; the overlay (the manifest has no `SYSTEM_ALERT_WINDOW`, and no overlay plugin is in `pubspec.yaml`); any character art.

**NEEDS REVIEW (architecture, because you said not to design it yet):**
- Layering: nothing defines draw order, anchor points or size for a layered character (base body plus top, bottom, hairstyle, accessories). `OutfitSlot` has no z-order.
- Animation: one image per asset. A shimeji-style character needs frames or states, and there is no model for them.
- The overlay is **Android-only** in practice; iOS has no equivalent of drawing over other apps. Decide whether iOS matters.
- Catalog art that ships inside the app (`LOCAL`) and user uploads (`S3`, `R2`, ...) need one rule for how Flutter resolves both.

### 2.8 Fresh database migration and recovery: PASS

All on new databases I created, never `mobpet_dev` or scratch:

| Check | Result |
|---|---|
| `migration status` on empty `mobpet_audit_fresh` | 5 pending, unsigned |
| `db migrate` | applied 5 migrations (222 of 233 operations ran; 11 had nothing to do because their postchecks already held) |
| `db verify` | contract signature and schema match |
| Second `db migrate` | no operations |
| Dump vs `mobpet_dev` | identical |
| All backend tests on the fresh database | 141 tests, 135 pass, 0 fail, 6 todo |
| `mobpet_audit_recovery` migrated only to `generation_lease_token`, with one user and one character, then migrated forward | **failed safely**: `MIGRATION.PRECHECK_FAILED: 1 row of "User" holds NULL in "passwordHash"`. Nothing changed: rows intact, still signed at `e1867fa`, no `username` column, old tables still there. |
| `pg_dump -Fc` of the fresh database (with one row), restored into `mobpet_audit_restore` | row present; `db verify` matches; status "Up to date" |
| `migrations/app/refs/db.json` before and after | same SHA-256 (`6ad44027…`) |

**Hazard (documented, not a bug):** migration 3 (`text_only_slots_username`) cannot be applied to a database that already has users or characters, because `username` and `slot` are required and have no default. Only an empty database, or a re-plan with `--backfill`, works. Every database so far was empty.

---

## 3. Existing automated test coverage

Counts are from runs in this session.

| Suite | Tests | Covers |
|---|---|---|
| `backend/test/chat.test.ts` | 30 | prompt layering, safety, crisis cards, error shape, `/health`, config |
| `backend/test/idempotency.test.ts` | 6 | in-memory idempotency |
| `backend/test/gemma.test.ts`, `gemini-flow.test.ts` | 13 | provider calls, retry, timeouts, key redaction |
| `backend/test/db-schema.integration.test.ts` | 47 | constraints, ownership, accounts, slots, wardrobe, docs-vs-database |
| `backend/test/generation-request.integration.test.ts` | 20 | store: claim, complete, cancel, lease, fencing |
| **Added:** `api-contract` (4), `api-db-parity` (9), `db-check-coverage` (6), `media-ownership-audit` (4), `persistent-chat-readiness` (2) | 25 | see sections 2.1 to 2.5 |
| Flutter `api_chat_service_test` (24), `retry_cancel_test` (20), `widget_test` (19) | 63 | contract, retry, cancel, controller, widgets |
| **Added:** Flutter `avatar_fallback_test` | 3 | avatar load error and fallback, with a control |
| Flutter `integration/backend_integration_test` | 10 | skipped by default; **ran 10/10** against `dev:fake` |

Totals: backend **141 tests, 135 pass, 0 fail, 6 `todo`** (identical on scratch and on the fresh database). Flutter **66 pass, 10 skipped** (those 10 pass when run with a backend). `tsc --noEmit` and `flutter analyze` are clean. `npm audit --omit=dev` reports 0 vulnerabilities.

`todo` tests are known gaps: node:test reports them but they do not fail the suite. Remove the `todo` option when the gap is fixed.

---

## 4. Missing tests and suggested test cases

| Area | Suggested test | Needs |
|---|---|---|
| Auth | Register, login by username and by email (case-insensitive), wrong password, logout, expired and revoked session | auth endpoints |
| Auth | Login throttle after N wrong passwords; reset flow: wrong email (1 to 5, then the 6th waits 30 s), correct email gives a single-use token, expired token refused | auth endpoints |
| Auth | Password stored as a hash, never returned by any response, never logged | auth endpoints |
| Ownership | Every read and write endpoint refuses another user's id (character, conversation, asset, settings) | service layer |
| Ownership | Cannot set a deleted or archived character as active; deleting the active character clears it | character service |
| Ownership | Image ownership (3 `todo` tests already written) | schema or service rule |
| Chat | Same-key retry after `FAILED` starts a new attempt (`todo` written) | decision on semantics |
| Chat | Cancel while generating aborts the Gemini call | abort signal |
| Chat | Persisted retry: one user message per submission, also after a manual retry | design decision |
| Chat | Restart recovery: a `PROCESSING` request with an expired lease is picked up | scheduler |
| Errors | 413 for an oversized body (`todo` written); 429 with `Retry-After` end to end | middleware |
| Errors | Flutter shows a "cannot be sent" message (no retry) for 400 and 409 | UI decision |
| Contract | `styleRules` round trip (`todo` written) | fix |
| Contract | Role, kind and field-name mapping between database and API (`USER` to `user`, `additionalPrompt` to `additionalInstructions`) | mapping code |
| Assets | A real avatar file loads; the upload size, type and ownership rules | upload endpoint |
| Migration | A rollback with `--to <dir>^`; applying migration 3 to a non-empty database with `--backfill` | decision |

---

## 5. Bugs and inconsistencies discovered

| # | Finding | Severity | Evidence |
|---|---|---|---|
| B1 | Same-key retry after `FAILED` is stuck (`claim` returns the failed request) | High for persistent chat | `persistent-chat-readiness` todo |
| B2 | Uploaded images are not ownership-checked (3 foreign keys) | Medium | `media-ownership-audit` todos |
| B3 | `styleRules` single-string form (2000) cannot round-trip through the list form (500 per rule) | Medium (latent) | `api-contract` todo |
| B4 | No request-body limit (20 MB accepted) | Medium | `api-contract` todo and curl |
| B5 | `store.get(id)` is not user-scoped; `get` and `findByKey` return `leaseToken` | Medium (readiness) | source, `generation-request.store.ts` |
| B6 | Flutter shows "try again" for permanent errors (400, 409, 413) | Low to Medium | source, `_errorText` |
| B7 | Locale `id` default vs English-only product | NEEDS REVIEW | source |
| B8 | `avatar_placeholder.png` is referenced but the folder only has `.gitkeep` | Low (no error raised) | `avatar_fallback_test` |
| B9 | `pubspec.yaml` lists `material`, `flutter_riverpod` and `flutter_secure_storage`, none imported. `material` is a third-party package from pub.dev, unrelated to Flutter's Material; likely added by mistake | Low (supply chain) | `grep` of `lib/` and `test/` |
| B10 | Migration 3 refuses a non-empty database | Info | recovery test |
| B11 | Stray files: `Untitled.java` at the repo root (contains your pasted task text; not mine) and the untracked agent folders (`.agents`, `.claude`, `.cursor`, `.devin`, `prisma-8.md`). Left untouched | Info | `git status` |

---

## 6. Security concerns

1. **HIGH (design decision): password reset can take over an account.** Anyone who knows a username **and** that user's email can reset the password; no email is sent or verified. The 5-try limit and growing wait slow guessing but do not stop someone who already knows the email. This is the design you chose. If you keep it, accept it explicitly. Also: showing a masked email to anyone who types a username reveals that the account exists and part of its email, and an attacker can keep a victim's reset waiting by guessing wrong.
2. **HIGH before any deployment: `/api/chat` is open and expensive.** No authentication, no rate limit, no body limit, and each call spends Gemini quota. Safe only while the server stays on `127.0.0.1`; never set `HOST=0.0.0.0` on an untrusted network.
3. **HIGH when auth is built: no login throttle and no hashing library yet.** Use argon2id or bcrypt, a throttle on wrong passwords, and constant-time comparison. Never log or return `passwordHash` (the ORM returns every column unless told otherwise).
4. **MEDIUM:** uploaded-image ownership gap (B2); `leaseToken` and request ids reachable through `get` / `findByKey` (B5); read isolation not implemented.
5. **MEDIUM (production):** release builds block cleartext HTTP (the manifest allows it only for debug, and iOS allows only local networking). A real deployment needs HTTPS. Tokens must go in `flutter_secure_storage`, not plain preferences.
6. **LOW to MEDIUM:** the placeholder classifier is not moderation; crisis contacts are unverified and withheld by default (correct for now).
7. **Good:** the API key is only in `backend/.env` (git-ignored; `.env.example` is tracked); errors never expose provider text or keys; `npm audit` clean; the database user does not need to be a superuser; no secrets in the schema.

---

## 7. Not implemented yet, so not fully testable

Registration and login; sessions and middleware; password reset endpoints; character create, edit and delete with slots; the active-character and overlay setting; the Android overlay; persistent chat (the store is built and tested but unused); conversation and message history screens; memory extraction and retrieval; image upload, storage and display; wardrobe and outfit screens and rendering; the clothing catalog; production moderation; rate limiting; HTTPS deployment; backups.

---

## 8. Recommended fixes, by severity

**Before authentication:**
1. Decide on the reset takeover risk (section 6, item 1). Options: accept it (small project), or also require something only the user has.
2. Decide the locale question (B7).
3. Add a request-body limit (about 2 MiB covers the largest legitimate body) and plan rate limiting. Then drop `todo` from that test.
4. Fix `styleRules` (B3): either raise the per-rule limit to 2000, or make the string form split into rules of at most 500, so a stored character always round-trips.

**During authentication:**
5. Add argon2id or bcrypt, a login throttle, and a session middleware that puts `userId` in the context. Strip `passwordHash` and `leaseToken` from every response.
6. Make every read `(id, userId)`-scoped (B5), starting with a user-scoped `get` in the store.

**Before persistent chat:**
7. Define "retry after FAILED" with the same key, and how a manual retry avoids a duplicate user message (B1 and section 2.5, item 2). Update the store, keep the existing tests passing, drop `todo`.
8. Pass an abort signal so cancel and fenced-out workers stop the Gemini call; add the 409 mappings; schedule `recoverExpired()`.

**Soon after:**
9. Enforce image ownership (B2). Two options: a **database rule** (the 3 `todo` tests assume this one: the insert fails with a foreign-key error), or a **service-layer check** (simpler, because catalog images have `ownerId = NULL` and a plain composite key would exclude them). If you choose the service layer, replace those 3 tests with service tests. The same applies to the FAILED-retry `todo` (B1): it encodes one option, "the same key starts a new attempt"; the other option is to keep `FAILED` terminal and have the client send a new key.
10. Make Flutter distinguish permanent errors (B6).
11. Remove the three unused Flutter dependencies, or use them (B9). Add a real avatar file or remove the placeholder path (B8).

**Later:** decide the layering and animation model before any wardrobe screens; prepare the overlay permission and Android-only scope; HTTPS; verified crisis contacts; real moderation.

---

## 9. Exact commands to reproduce

Run from `/home/anindya/Documents/MobPet`. `mobpet_scratch_validate` is the test database. Use `unset DATABASE_URL` so only the test database is used.

```bash
# Backend: type check, all tests (141 tests: 135 pass, 6 todo)
cd backend
unset DATABASE_URL
export TEST_DATABASE_URL='postgresql:///mobpet_scratch_validate?host=/var/run/postgresql'
npm run typecheck
npm test
npm audit --omit=dev

# Without a database the 5 integration files do not run: 53 tests, 51 pass, 2 todo
env -u TEST_DATABASE_URL npm test

# Only the audit tests
node --import tsx --test test/api-contract.test.ts test/api-db-parity.integration.test.ts \
  test/db-check-coverage.integration.test.ts test/media-ownership-audit.integration.test.ts \
  test/persistent-chat-readiness.integration.test.ts

# Flutter: unit and widget tests (66 pass, 10 skipped), analysis
cd ../mobile
flutter test
flutter analyze

# Flutter against the real Hono app with a fake AI (10 pass)
cd ../backend && PORT=3001 node --import tsx test/support/fake-server.ts &   # note the PID; stop it with: kill <that PID>
cd ../mobile && flutter test test/integration --dart-define=BACKEND_URL=http://127.0.0.1:3001
```

Fresh migration and recovery (new databases only):

```bash
cd backend && unset DATABASE_URL TEST_DATABASE_URL
psql -d postgres -c 'create database mobpet_audit_fresh'
AUD='postgresql:///mobpet_audit_fresh?host=/var/run/postgresql'
npx prisma migration status --db "$AUD"                   # 5 pending
npx prisma db migrate --db "$AUD" --no-advance-ref
npx prisma db verify --db "$AUD"
npx prisma db migrate --db "$AUD" --no-advance-ref        # no operations
diff <(pg_dump -d mobpet_audit_fresh --schema-only | grep -v restrict) \
     <(pg_dump -d mobpet_dev --schema-only | grep -v restrict) && echo IDENTICAL
TEST_DATABASE_URL="$AUD" npm test

# Failed-migration atomicity
psql -d postgres -c 'create database mobpet_audit_recovery'
REC='postgresql:///mobpet_audit_recovery?host=/var/run/postgresql'
npx prisma db migrate --db "$REC" --no-advance-ref --to 20261217T0430_generation_lease_token
psql "$REC" -c "insert into \"User\"(email) values ('keep@example.com')" \
            -c "insert into \"Character\"(\"ownerId\",name) select id,'Keep' from \"User\""
npx prisma db migrate --db "$REC" --no-advance-ref        # fails with MIGRATION.PRECHECK_FAILED, changes nothing

# Dump and restore
pg_dump -d mobpet_audit_fresh -Fc -f /tmp/fresh.dump
psql -d postgres -c 'create database mobpet_audit_restore'
pg_restore -d mobpet_audit_restore --no-owner /tmp/fresh.dump
npx prisma db verify --db 'postgresql:///mobpet_audit_restore?host=/var/run/postgresql'
```

HTTP probes (start the fake server first): `curl -s -H 'content-type: application/json' -d '{bad' http://127.0.0.1:3001/api/chat` (400), and a body over 20 MB (accepted today).

**Databases created by this audit** (not dropped, as you asked me never to delete data). Drop them yourself when you no longer need them:

```bash
psql -d postgres -c 'drop database mobpet_audit_fresh' -c 'drop database mobpet_audit_recovery' -c 'drop database mobpet_audit_restore'
```

`mobpet_dev` and `mobpet_scratch_validate` have 0 rows; `fandom_web` was only read (read-only session) and has none of our tables.

---

## 10. Recommended implementation order

1. **Housekeeping, about an hour:** decisions on the reset risk and locale; body limit; `styleRules` fix; remove unused Flutter dependencies.
2. **Authentication backend:** hashing, register, login (username or email), logout, session middleware, login throttle, and the tests in section 4. Everything else needs it.
3. **Request context and ownership:** `userId` in context, user-scoped reads, the image ownership rule.
4. **Characters:** create, edit, delete with slots 1 to 3, the active character, avatar upload and storage.
5. **Persistent chat:** settle the FAILED-retry and manual-retry rules, then wire the store, abort signal, 409 mapping and the recovery timer. Keep the existing Flutter retry and cancel tests green.
6. **Password reset endpoints** (after login exists).
7. **Landing page and overlay** (Android first), then settings.
8. **Wardrobe and rendering:** decide the layering and animation model first.
9. **Hardening:** rate limits, HTTPS, verified crisis contacts, production moderation, backups.

---

## Before you proceed with authentication and persistent chat: fix or decide these

1. **Decide** whether to accept the password-reset takeover risk (anyone with a username and its email can reset the password).
2. **Decide** the locale (`id` vs English) for crisis contacts.
3. **Add** a request-body limit and a plan for rate limiting, so the open Gemini endpoint is never exposed.
4. **Fix** the `styleRules` length mismatch so stored characters round-trip.
5. **Choose** how a failed request is retried with the same key, and how a manual retry avoids a duplicate user message. Persistent chat should not start until this is settled.
6. **Add** user-scoped reads and an image-ownership rule while building authentication, not afterwards.
7. **Tidy:** remove the unused Flutter dependencies (especially the stray `material` package), and the stray `Untitled.java`.
