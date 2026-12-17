// Integration tests for GenerationRequestStore against a real PostgreSQL.
// Each store call commits for real (the races need separate connections), so
// the fixtures are committed too and removed in `after`. Use a scratch
// database that has the migrations applied (see db-schema.integration.test.ts).
// Skipped when TEST_DATABASE_URL is not set.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import pg from 'pg';

import { createDb, type Db } from '../src/prisma/db.js';
import {
  GenerationRequestStore,
  IdempotencyKeyReusedError,
  fingerprintOf,
} from '../src/services/generation-request.store.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);

describe('GenerationRequestStore', { skip }, () => {
  let pool: pg.Pool;
  let db: Db;
  let clock = new Date();
  const store = () =>
    new GenerationRequestStore(db, { leaseMs: 60_000, maxAttempts: 3, now: () => clock });
  let seq = 0;

  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 12 });
    db = createDb(url!);
  });

  after(async () => {
    // children first: history foreign keys are RESTRICT on purpose
    const users = `(SELECT id FROM "User" WHERE email LIKE 'store-${RUN}-%')`;
    const convs = `(SELECT id FROM "Conversation" WHERE "userId" IN ${users})`;
    for (const sql of [
      `DELETE FROM "GenerationRequest" WHERE "userId" IN ${users}`,
      `DELETE FROM "Message" WHERE "conversationId" IN ${convs}`,
      `DELETE FROM "Conversation" WHERE "userId" IN ${users}`,
      `DELETE FROM "Character" WHERE "ownerId" IN ${users}`,
      `DELETE FROM "User" WHERE email LIKE 'store-${RUN}-%'`,
    ]) {
      await pool.query(sql);
    }
    await pool.end();
    await db.close();
  });

  /** A committed user with a character and a conversation. */
  async function fixture() {
    const n = ++seq;
    const u = (await pool.query('INSERT INTO "User"("username", email, "passwordHash") VALUES ($1, $2, \'h\') RETURNING id', [`store${RUN}${n}`, `store-${RUN}-${n}@example.com`])).rows[0].id as string;
    const c = (await pool.query('INSERT INTO "Character"("ownerId", name, slot) VALUES ($1, $2, 1) RETURNING id', [u, `c${n}`])).rows[0].id as string;
    const conv = (await pool.query('INSERT INTO "Conversation"("userId","characterId") VALUES ($1,$2) RETURNING id', [u, c])).rows[0].id as string;
    return { userId: u, characterId: c, conversationId: conv };
  }

  const count = async (sql: string, params: unknown[]) => Number((await pool.query(sql, params)).rows[0].n);
  const messages = (conversationId: string, role: 'USER' | 'ASSISTANT') =>
    count('SELECT count(*) n FROM "Message" WHERE "conversationId" = $1 AND role = $2', [conversationId, role]);

  const input = (f: { userId: string; conversationId: string }, key: string, content = 'hello', extra: unknown = {}) => ({
    userId: f.userId,
    conversationId: f.conversationId,
    idempotencyKey: key,
    content,
    fingerprintSource: { content, extra },
  });

  // --- fingerprint ----------------------------------------------------------

  it('fingerprints ignore key order and undefined, but notice any real change', () => {
    assert.equal(fingerprintOf({ a: 1, b: [1, { c: 2, d: 3 }] }), fingerprintOf({ b: [1, { d: 3, c: 2 }], a: 1, z: undefined }));
    assert.notEqual(fingerprintOf({ a: 1 }), fingerprintOf({ a: 2 }));
    assert.notEqual(fingerprintOf({ a: ['x', 'y'] }), fingerprintOf({ a: ['y', 'x'] }));
  });

  // --- ownership ------------------------------------------------------------

  it('a user cannot start a request in another user\'s conversation, and nothing is left behind', async () => {
    const owner = await fixture();
    const intruder = await fixture();
    await assert.rejects(
      store().claim({ ...input(owner, `own-${RUN}-0001`), userId: intruder.userId }),
      (e: any) => e.sqlState === '23503',
    );
    assert.equal(await messages(owner.conversationId, 'USER'), 0, 'the user message was rolled back');
    assert.equal(await count('SELECT count(*) n FROM "GenerationRequest" WHERE "userId" = $1', [intruder.userId]), 0);
  });

  // --- idempotency ----------------------------------------------------------

  it('a duplicate idempotency key does not create another user message', async () => {
    const f = await fixture();
    const key = `dup-${RUN}-0001`;
    const first = await store().claim(input(f, key));
    assert.equal(first.outcome, 'started');
    for (let i = 0; i < 3; i++) {
      const again = await store().claim(input(f, key));
      assert.equal(again.outcome, 'existing');
      assert.equal(again.request.id, first.request.id);
    }
    assert.equal(await messages(f.conversationId, 'USER'), 1);
    assert.equal(await count('SELECT count(*) n FROM "GenerationRequest" WHERE "userId" = $1', [f.userId]), 1);
  });

  it('reusing a key with different content is a conflict and stores nothing', async () => {
    const f = await fixture();
    const key = `reuse-${RUN}-0001`;
    await store().claim(input(f, key, 'hello'));
    await assert.rejects(store().claim(input(f, key, 'something else')), IdempotencyKeyReusedError);
    // same text but a different character profile / history is also a different request
    await assert.rejects(store().claim(input(f, key, 'hello', { styleRules: ['x'] })), IdempotencyKeyReusedError);
    assert.equal(await messages(f.conversationId, 'USER'), 1);
  });

  it('the same key from two users is two independent requests', async () => {
    const a = await fixture();
    const b = await fixture();
    const key = `shared-${RUN}-0001`;
    assert.equal((await store().claim(input(a, key))).outcome, 'started');
    assert.equal((await store().claim(input(b, key))).outcome, 'started');
  });

  it('concurrent retries start one generation and store one user message', async () => {
    const f = await fixture();
    const key = `race-${RUN}-0001`;
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => store().claim(input(f, key))));
    const ok = results.map((r) => (r.status === 'fulfilled' ? r.value : assert.fail(String((r as PromiseRejectedResult).reason))));
    assert.equal(ok.filter((r) => r.outcome === 'started').length, 1);
    assert.equal(new Set(ok.map((r) => r.request.id)).size, 1);
    assert.equal(await messages(f.conversationId, 'USER'), 1);
  });

  // --- completion -----------------------------------------------------------

  it('successful completion satisfies every GenerationRequest constraint', async () => {
    const f = await fixture();
    const { request } = await store().claim(input(f, `ok-${RUN}-00001`));
    assert.equal(request.status, 'PROCESSING');
    const done = await store().complete(request, { content: 'hi there', safetyCategories: ['normal'] });
    assert.ok(done.completed);
    const row = (await pool.query('SELECT * FROM "GenerationRequest" WHERE id = $1', [request.id])).rows[0];
    assert.equal(row.status, 'COMPLETED');
    assert.equal(row.assistantMessageId, (done as any).assistantMessageId);
    assert.ok(row.completedAt);
    const reply = (await pool.query('SELECT * FROM "Message" WHERE id = $1', [row.assistantMessageId])).rows[0];
    assert.equal(reply.role, 'ASSISTANT');
    assert.equal(reply.replyToMessageId, request.userMessageId);
    assert.equal(reply.conversationId, f.conversationId);
    assert.deepEqual(reply.safetyCategories, ['normal']);
    assert.ok((await pool.query('SELECT "lastMessageAt" FROM "Conversation" WHERE id = $1', [f.conversationId])).rows[0].lastMessageAt);
  });

  it('a second completion is refused and no duplicate reply is stored', async () => {
    const f = await fixture();
    const { request } = await store().claim(input(f, `twice-${RUN}-0001`));
    assert.ok((await store().complete(request, { content: 'one' })).completed);
    const second = await store().complete(request, { content: 'two' });
    assert.deepEqual(second, { completed: false, status: 'COMPLETED', leaseLost: false });
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 1);
  });

  it('concurrent completions produce exactly one assistant reply', async () => {
    const f = await fixture();
    const { request } = await store().claim(input(f, `multi-${RUN}-0001`));
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => store().complete(request, { content: `reply ${i}` })));
    assert.equal(results.filter((r) => r.completed).length, 1);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 1, 'the losers rolled their messages back');
  });

  // --- cancellation ---------------------------------------------------------

  it('cancellation prevents a late assistant response from being persisted', async () => {
    const f = await fixture();
    const { request } = await store().claim(input(f, `cancel-${RUN}-0001`));
    assert.equal(await store().requestCancel(request.id), true);
    const late = await store().complete(request, { content: 'too late' });
    assert.deepEqual(late, { completed: false, status: 'CANCEL_REQUESTED', leaseLost: false });
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 0);
    assert.equal(await store().settleCancelled(request), true);
    assert.equal((await store().get(request.id))!.status, 'CANCELLED');
    // still refused once fully cancelled
    assert.equal((await store().complete(request, { content: 'later' })).completed, false);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 0);
  });

  it('a completed request cannot be cancelled', async () => {
    const f = await fixture();
    const { request } = await store().claim(input(f, `late-cancel-${RUN}-1`));
    await store().complete(request, { content: 'done' });
    assert.equal(await store().requestCancel(request.id), false);
    assert.equal((await store().get(request.id))!.status, 'COMPLETED');
  });

  it('cancellation versus completion: exactly one wins, never both', async () => {
    let completedWins = 0;
    let cancelWins = 0;
    for (let i = 0; i < 25; i++) {
      const f = await fixture();
      const { request } = await store().claim(input(f, `cvc-${RUN}-${String(i).padStart(4, '0')}`));
      // Alternate who starts first so both orders of arrival are exercised.
      const tasks = i % 2 === 0
        ? [store().complete(request, { content: 'reply' }), store().requestCancel(request.id)]
        : [store().requestCancel(request.id), store().complete(request, { content: 'reply' })];
      const [a, b] = await Promise.all(tasks);
      const completed = i % 2 === 0 ? (a as any).completed : (b as any).completed;
      const cancelled = i % 2 === 0 ? b : a;
      const row = (await store().get(request.id))!;
      const replies = await messages(f.conversationId, 'ASSISTANT');
      if (completed) {
        completedWins++;
        assert.equal(cancelled, false, 'cancel must not succeed after completion');
        assert.equal(row.status, 'COMPLETED');
        assert.equal(replies, 1);
      } else {
        cancelWins++;
        assert.equal(cancelled, true);
        assert.equal(row.status, 'CANCEL_REQUESTED');
        assert.equal(row.assistantMessageId, null);
        assert.equal(replies, 0, 'the rolled-back reply must not exist');
      }
    }
    assert.equal(completedWins + cancelWins, 25);
  });

  // --- lease recovery -------------------------------------------------------

  it('a request abandoned by a crashed worker is recovered through its lease', async () => {
    const f = await fixture();
    clock = new Date('2026-06-01T10:00:00Z');
    const { request } = await store().claim(input(f, `lease-${RUN}-0001`));
    assert.equal(request.leaseExpiresAt!.getTime(), clock.getTime() + 60_000);

    // the worker is still within its lease: nothing to recover
    clock = new Date('2026-06-01T10:00:30Z');
    assert.deepEqual((await store().recoverExpired()).taken.map((r) => r.id).filter((id) => id === request.id), []);

    // the worker "crashed": the lease runs out and another worker takes over
    clock = new Date('2026-06-01T10:02:00Z');
    const recovered = await store().recoverExpired();
    const mine = recovered.taken.find((r) => r.id === request.id)!;
    assert.ok(mine, 'the abandoned request is handed to a new worker');
    assert.equal(mine.attemptCount, 2);
    assert.equal(mine.leaseExpiresAt!.getTime(), clock.getTime() + 60_000);
    assert.notEqual(mine.leaseToken, request.leaseToken, 'takeover mints a new fencing token');

    // the new worker can finish it; the original reply slot is still unused
    assert.ok((await store().complete(mine, { content: 'recovered reply' })).completed);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 1);
    clock = new Date();
  });

  it('two sweepers cannot take the same abandoned request', async () => {
    const f = await fixture();
    clock = new Date('2026-06-02T10:00:00Z');
    const { request } = await store().claim(input(f, `sweep-${RUN}-0001`));
    clock = new Date('2026-06-02T10:05:00Z');
    const runs = await Promise.all([store().recoverExpired(), store().recoverExpired(), store().recoverExpired()]);
    const takers = runs.filter((r) => r.taken.some((t) => t.id === request.id));
    assert.equal(takers.length, 1);
    assert.equal((await store().get(request.id))!.attemptCount, 2);
    clock = new Date();
  });

  it('a request abandoned too many times fails; an abandoned cancel is settled', async () => {
    const f = await fixture();
    clock = new Date('2026-06-03T10:00:00Z');
    const { request } = await store().claim(input(f, `exhaust-${RUN}-001`));
    for (let minute = 2; minute <= 6; minute += 2) {
      clock = new Date(`2026-06-03T10:0${minute}:00Z`);
      await store().recoverExpired();
    }
    const failed = (await store().get(request.id))!;
    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.attemptCount, 3);
    assert.match(failed.lastError ?? '', /abandoned/);

    const g = await fixture();
    clock = new Date('2026-06-04T10:00:00Z');
    const second = await store().claim(input(g, `abandon-${RUN}-001`));
    await store().requestCancel(second.request.id);
    clock = new Date('2026-06-04T10:05:00Z');
    await store().recoverExpired();
    assert.equal((await store().get(second.request.id))!.status, 'CANCELLED');
    clock = new Date();
  });

  it('a live worker can extend its lease, a finished one cannot', async () => {
    const f = await fixture();
    clock = new Date('2026-06-05T10:00:00Z');
    const { request } = await store().claim(input(f, `beat-${RUN}-00001`));
    clock = new Date('2026-06-05T10:00:50Z');
    assert.equal(await store().heartbeat(request), true);
    assert.equal((await store().get(request.id))!.leaseExpiresAt!.getTime(), clock.getTime() + 60_000);
    await store().complete(request, { content: 'x' });
    assert.equal(await store().heartbeat(request), false);
    clock = new Date();
  });

  // --- fencing --------------------------------------------------------------

  it('every claim gets its own unguessable token, and a retry never receives it', async () => {
    const f = await fixture();
    const first = await store().claim(input(f, `tok-${RUN}-000001`));
    assert.match(first.request.leaseToken!, /^[0-9a-f-]{36}$/);
    const retry = await store().claim(input(f, `tok-${RUN}-000001`));
    assert.equal(retry.outcome, 'existing');
    assert.equal(retry.request.leaseToken, null, 'the token is withheld from retries');
    // a retry holding no token cannot change the request
    assert.deepEqual(await store().complete(retry.request, { content: 'x' }), { completed: false, status: 'PROCESSING', leaseLost: true });
    assert.equal(await store().heartbeat(retry.request), false);
    assert.equal(await store().fail(retry.request, 'nope'), false);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 0);
    const other = await fixture();
    const second = await store().claim(input(other, `tok-${RUN}-000002`));
    assert.notEqual(second.request.leaseToken, first.request.leaseToken);
  });

  it('an expired worker cannot complete a request after another worker recovered it', async () => {
    const f = await fixture();
    clock = new Date('2026-07-01T10:00:00Z');
    const { request: workerA } = await store().claim(input(f, `fence-${RUN}-00001`));

    // worker A stalls past its lease; a sweeper hands the request to worker B
    clock = new Date('2026-07-01T10:05:00Z');
    const workerB = (await store().recoverExpired()).taken.find((r) => r.id === workerA.id)!;
    assert.ok(workerB);
    assert.notEqual(workerB.leaseToken, workerA.leaseToken);

    // worker A wakes up with a (late) model answer: it is refused and nothing is stored
    const late = await store().complete(workerA, { content: 'late answer from A' });
    assert.deepEqual(late, { completed: false, status: 'PROCESSING', leaseLost: true });
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 0, 'the stale reply was rolled back');
    const row = (await store().get(workerA.id))!;
    assert.equal(row.status, 'PROCESSING');
    assert.equal(row.assistantMessageId, null);
    assert.equal(row.leaseToken, workerB.leaseToken, 'B still holds the request');

    // A can also not fail it, extend it or settle it ...
    assert.equal(await store().fail(workerA, 'A gave up'), false);
    assert.equal(await store().heartbeat(workerA), false);
    assert.equal((await store().get(workerA.id))!.status, 'PROCESSING');

    // ... while B, the current holder, completes it normally
    const done = await store().complete(workerB, { content: 'answer from B' });
    assert.ok(done.completed);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 1);
    const reply = (await pool.query('SELECT content FROM "Message" WHERE id = $1', [(done as any).assistantMessageId])).rows[0];
    assert.equal(reply.content, 'answer from B');

    // and once finished, neither worker can complete again
    assert.equal((await store().complete(workerA, { content: 'again' })).completed, false);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 1);
    clock = new Date();
  });

  it('the stale worker and the new worker racing to complete produce exactly one reply', async () => {
    for (let i = 0; i < 10; i++) {
      const f = await fixture();
      clock = new Date('2026-07-02T10:00:00Z');
      const { request: a } = await store().claim(input(f, `fr-${RUN}-${String(i).padStart(6, '0')}`));
      clock = new Date('2026-07-02T10:05:00Z');
      const b = (await store().recoverExpired()).taken.find((r) => r.id === a.id)!;
      const results = await Promise.all([store().complete(a, { content: 'A' }), store().complete(b, { content: 'B' })]);
      assert.equal(results.filter((r) => r.completed).length, 1);
      assert.equal(results[0].completed, false, 'the stale worker always loses');
      assert.equal(await messages(f.conversationId, 'ASSISTANT'), 1);
    }
    clock = new Date();
  });

  it('after recovery settles an abandoned cancel, a late settle or complete from the old worker is a no-op', async () => {
    const f = await fixture();
    clock = new Date('2026-07-03T10:00:00Z');
    const { request } = await store().claim(input(f, `fcancel-${RUN}-001`));
    await store().requestCancel(request.id);
    // the worker never settles (it crashed); recovery cancels the request once the lease runs out
    clock = new Date('2026-07-03T10:05:00Z');
    await store().recoverExpired();
    assert.equal((await store().get(request.id))!.status, 'CANCELLED');
    // the old worker wakes up: nothing it does changes the request or stores a reply
    assert.equal(await store().settleCancelled(request), false);
    assert.equal((await store().complete(request, { content: 'x' })).completed, false);
    assert.equal(await messages(f.conversationId, 'ASSISTANT'), 0);
    assert.equal((await store().get(request.id))!.status, 'CANCELLED');
    clock = new Date();
  });
});
