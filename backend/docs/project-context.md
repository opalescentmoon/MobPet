# MobPet: project context and target system design

A handoff file. It records the current state of the repo, the decisions made so far, and how the pieces should fit together. For schema details see `docs/database.md`, which is the authoritative reference for tables, constraints and the generation-request lifecycle.

Last updated: 2026-12-17. Nothing described here is committed yet.

---

## 1. What the project is

- `mobile/`: Flutter app, an AI companion/pet chat client.
- `backend/`: Hono + TypeScript server that calls the Gemini API (`gemini-3.5-flash-lite`).
- Database: PostgreSQL 18 with **Prisma ORM 8**. The CLI is `8.0.0-rc.43` and the runtime is `@prisma/orm-postgres 8.0.0-rc.28`.

### Hard rules (do not break)

- The API key stays on the backend only. Never print `.env` values. Show variable names only.
- No API keys in Postgres. No image binaries in Postgres. No payments.
- Don't change Gemini routing, the prompt hierarchy, the safety classification, or retry/cancel behaviour.
- `/api/chat` and the in-memory `IdempotencyStore` stay as they are until a deliberate migration (section 5).
- Never reset or drop an existing database.
- Never touch `fandom_web`. It belongs to another project (owner `group_project`). Read-only sessions only.
- Don't delete `mobpet_scratch_validate`. Don't commit unless asked.
- Leave the untracked agent files alone (`.agents/`, `.claude/`, `.cursor/`, `.devin/`, `prisma-8.md`, `.gitattributes`).

---

## 2. Completed work

| Area | State |
|---|---|
| Flutter retry/cancel/idempotency | Done |
| Timeout diagnostics, Gemini model switch | Done |
| Emulator connectivity (Flutter to Hono) | Done |
| Prisma 8 contract, 22 models, 13 enums | Done |
| Migrations `init_schema`, `generation_lease_token`, `text_only_slots_username`, `email_at_password_reset_lock`, `password_reset_lock_until` | Applied to `mobpet_dev` and scratch |
| `GenerationRequestStore` with lease fencing | Done and tested; no caller yet |
| `/health` reports database status | Done |
| `docs/database.md` | Done |

Test status: 116 of 116 pass with `TEST_DATABASE_URL` set to the scratch database. 49 pass, with the integration suites skipped, when it is unset.

---

## 3. Databases

| Database | Purpose | Owner | Notes |
|---|---|---|---|
| `mobpet_dev` | Development (`DATABASE_URL` in `.env`) | `anindya` | 22 tables, 0 rows, 5 migrations applied |
| `mobpet_scratch_validate` | Integration tests (`TEST_DATABASE_URL`) | `anindya` | Keep. Tests clean up their own rows |
| `fandom_web` | Unrelated project | `group_project` | Do not use |

Connection: local socket, no password: `postgresql:///mobpet_dev?host=/var/run/postgresql`.

`DATABASE_URL` is read from `.env` by `prisma.config.ts` and `src/index.ts`. `TEST_DATABASE_URL` is read from the shell environment only; the tests don't load dotenv. Run `unset DATABASE_URL TEST_DATABASE_URL` before a Prisma command so that only `.env` counts, then confirm the resolved database name before any apply.

---

## 4. Schema design in brief

Modules: A auth, B characters, C chat, D memory, E wardrobe, F media, G safety/config. Product scope (see `docs/database.md` section 0): text-only English chat, sign-in by username or email plus password, password reset by typing the full email (after more than 5 wrong tries, a growing wait: 30 s, 1 min, 2 min ...), at most 3 characters per user, no relationship levels, no inventory (every outfit is available), and a character overlay setting.

Cross-cutting rules:

- UUID primary keys (`gen_random_uuid()`, `uuid(7)` on create).
- **Ownership by composite FK.** 15 composite foreign keys make cross-user references impossible at the database level. A message can't point at another user's conversation, and so on.
- **Soft delete** through `deletedAt`. Delete policy over 38 FKs: 18 RESTRICT, 10 CASCADE, 10 SET NULL. Composite SET NULL is avoided because it would null the owner column.
- Enums are stored as text plus a CHECK constraint. 53 CHECKs, 30 unique constraints, 91 indexes.
- `Character.styleRules` is `text[]` end to end: Flutter `List<String>`, backend `string[]`, one prompt bullet per rule. The API also accepts one string up to 2000 characters and normalises it to a single rule. A CHECK mirrors the API limits (name 60, gender 40, nickname 60, bio 2000, personality 2000, additionalPrompt 4000, at most 30 style rules).

### GenerationRequest

This is the idempotent record of one AI reply.

- `UNIQUE(userId, idempotencyKey)`. The key is per user, which is a deliberate deviation from the original brief.
- `requestFingerprint` is a hash of the content. The same key with different content is rejected (`IDEMPOTENCY_KEY_REUSED`).
- `leaseExpiresAt` and `leaseToken` implement the worker lease and fencing.
- Status values: PENDING, PROCESSING, CANCEL_REQUESTED, COMPLETED, CANCELLED, FAILED.
- Immediate CHECKs:
  - COMPLETED if and only if `assistantMessageId` is set.
  - PROCESSING requires a lease, `startedAt` and a token.

---

## 5. How the system should work (target flow)

This is the intended end state for `/api/chat`. It is **not wired yet**. Today `/api/chat` still uses the in-memory idempotency store.

### 5.1 Request lifecycle

```
Flutter ──POST /api/chat (idempotency key)──▶ Hono route
                                                 │
                    store.claim({userId, conversationId, key, content})
                                                 │
        ┌────────────────────┬───────────────────┴───────────────┐
   new request          existing & COMPLETED          existing & in progress
   (token minted)       → return stored reply         → 409 / tell client to poll
        │
  safety classify → build prompt → call Gemini (with AbortSignal)
        │
  store.complete(holder, reply)
        │
  COMPLETED → 200 with reply        leaseLost → 409, discard the reply
```

### 5.2 Claim

One transaction inserts the USER message, then inserts the request as PROCESSING. The lease is set, `attemptCount` is 1, and a fresh random `leaseToken` is minted. A duplicate key returns the existing request with `leaseToken: null`, so a retry can never act as the lease holder.

### 5.3 Complete

One transaction:

1. Insert the ASSISTANT message.
2. Run one conditional UPDATE that sets `status='COMPLETED'`, `assistantMessageId` and `completedAt` together. It matches only when the id matches, the status is PENDING or PROCESSING, and **`leaseToken` equals the caller's token**.
3. If it changed 0 rows, throw and roll back, so no reply is stored.
4. On success, update `Conversation.lastMessageAt`.

The reply must be inserted before the UPDATE, because the immediate CHECK forbids COMPLETED without a reply.

### 5.4 Cancel

- `requestCancel(id)` needs no token. PENDING becomes CANCELLED. PROCESSING becomes CANCEL_REQUESTED.
- The worker that holds the lease calls `settleCancelled(holder)` when it notices.
- A cancelled request can never receive a reply, because `complete` only matches PENDING or PROCESSING.
- A COMPLETED request cannot be cancelled.

### 5.5 Lease, recovery and fencing

- A worker extends its lease with `heartbeat(holder)`.
- `recoverExpired()` runs periodically. For each expired PROCESSING or CANCEL_REQUESTED row it makes a compare-and-set update:
  - CANCEL_REQUESTED becomes CANCELLED.
  - PROCESSING with attempts exhausted becomes FAILED (`abandoned: attempts exhausted`).
  - Otherwise `attemptCount` goes up by one, the lease is renewed, and **a new token is minted**. The row goes to a new worker.
- Every worker-side write (`complete`, `fail`, `heartbeat`, `settleCancelled`) requires the current token. A worker that lost its lease can't change anything, and its reply is rolled back.
- The store API is `fail(holder, err)`, `heartbeat(holder)`, `settleCancelled(holder)`, and `complete(request, reply)` returning `{completed, leaseLost, ...}`. `holder` is `{id, leaseToken}`.

### 5.6 What a route must do when it wires this in

- Strip `leaseToken` from anything returned to clients. `get()` and `findByKey()` return it.
- Map `IDEMPOTENCY_KEY_REUSED` and `leaseLost` to HTTP 409.
- Pass an `AbortSignal` to the Gemini call and abort it when the lease is lost or cancel is requested.
- Run `recoverExpired()` on a timer, and close the database on shutdown.

### 5.7 Health

`GET /health` always returns 200 with `database: 'up' | 'down' | 'not_configured'`. The probe times out after 1.5 s, so a hung database can't hang the health check. If `DATABASE_URL` is unset, the server runs without a database.

---

## 6. Working with the database

All commands run from `backend/`. Verify with `--help` before using a command you haven't used before. There is no `prisma validate`; `contract emit` is the validation.

```bash
npx prisma --version
npx prisma contract emit                       # after editing src/prisma/contract.prisma
npx prisma migration plan --name <name> --from <previous-migration-dir>
npx prisma migration status                    # uses DATABASE_URL from .env
npx prisma db migrate --show                   # preview: which database, which migrations
npx prisma db migrate                          # apply; advances the db ref
npx prisma db verify
npx prisma migration check
```

Rules:

- Never edit an applied migration. Plan a new one.
- Use `--db "$URL"` for another database and add `--no-advance-ref` so the ref only follows `mobpet_dev`.
- `db init` and `db update` write no migration files. Don't use them for this project.
- `migrations/app/refs/db.json` records the current ref (`eac1b6f…`). Commit it with `migrations/`.

Tests:

```bash
unset DATABASE_URL
export TEST_DATABASE_URL='postgresql:///mobpet_scratch_validate?host=/var/run/postgresql'
npm run typecheck
npm test
```

---

## 7. Remaining work

1. Wire `/api/chat` to `GenerationRequestStore`, then retire the in-memory `IdempotencyStore`. Keep the response contract and the Flutter retry/cancel behaviour unchanged.
2. Add 409 mapping and strip `leaseToken` in the route layer.
3. Abort the Gemini call when a worker is fenced out or cancelled.
4. Run `recoverExpired()` on a schedule.
5. Implement the other modules' endpoints (characters, memory, wardrobe, media) as separate tasks.
6. Read isolation (a user only reads their own rows) is the service layer's job. The composite FKs prevent cross-user writes but don't filter reads.
7. Lease expiry uses the application server's clock. If there are several servers, consider the database clock.
8. Decide what to do about the untracked agent-config files (`.agents/`, `.claude/`, `.cursor/`, `.devin/`, `prisma-8.md`, `.gitattributes`), and commit when ready: `docs/`, `migrations/` (including `refs/db.json`), `prisma.config.ts`, `src/prisma/`, the store, and the tests.

## 8. Operational notes

- Starting the server with `npx tsx` leaves a wrapper process. SIGTERM sent to the wrapper doesn't reach the node child, so the close-database-on-shutdown step runs only when node gets the signal. Use `npm start` on the built `dist`, or find the node child's PID and stop that one. Never use a broad `pkill`.
- Prisma path settings in `prisma.config.ts` resolve relative to the config file.
- A PostgreSQL RESTRICT violation raises SQLSTATE `23001`, not `23503`.
