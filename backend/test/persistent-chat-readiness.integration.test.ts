// Audit: behaviour that the CURRENT in-memory /api/chat has and that the
// database store must also have before /api/chat is moved onto it. The store is
// not wired in yet. Tests marked `todo` expose a gap (see AUDIT_REPORT.md) and
// do not fail the suite. Committed fixtures are removed in `after`.
// NOTE: the FAILED-retry todo encodes ONE option (the same key starts a new attempt,
// like the in-memory store). The other option is to keep FAILED terminal and have
// the client send a new key; if you choose that, rewrite the test instead.
// Needs TEST_DATABASE_URL (migrated scratch database).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import pg from 'pg';

import { createDb, type Db } from '../src/prisma/db.js';
import { GenerationRequestStore } from '../src/services/generation-request.store.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);

describe('persistent chat readiness (audit)', { skip }, () => {
  let pool: pg.Pool;
  let db: Db;
  const store = () => new GenerationRequestStore(db, { leaseMs: 60_000, maxAttempts: 3 });

  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 2 });
    db = createDb(url!);
  });
  after(async () => {
    const users = `(SELECT id FROM "User" WHERE email LIKE 'ready-${RUN}-%')`;
    for (const sql of [
      `DELETE FROM "GenerationRequest" WHERE "userId" IN ${users}`,
      `DELETE FROM "Message" WHERE "conversationId" IN (SELECT id FROM "Conversation" WHERE "userId" IN ${users})`,
      `DELETE FROM "Conversation" WHERE "userId" IN ${users}`,
      `DELETE FROM "Character" WHERE "ownerId" IN ${users}`,
      `DELETE FROM "User" WHERE email LIKE 'ready-${RUN}-%'`,
    ]) await pool.query(sql);
    await pool.end();
    await db.close();
  });

  let seq = 0;
  async function fixture() {
    const n = ++seq;
    const u = (await pool.query(`INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,'h') RETURNING id`, [`ready${RUN}${n}`, `ready-${RUN}-${n}@example.com`])).rows[0].id as string;
    const c = (await pool.query(`INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,'c',1) RETURNING id`, [u])).rows[0].id as string;
    const conv = (await pool.query(`INSERT INTO "Conversation"("userId","characterId") VALUES ($1,$2) RETURNING id`, [u, c])).rows[0].id as string;
    return { userId: u, conversationId: conv };
  }
  const input = (f: { userId: string; conversationId: string }, key: string) => ({
    ...f,
    idempotencyKey: key,
    content: 'hello',
    fingerprintSource: { content: 'hello' },
  });

  it('a retry with the same key after a FAILED attempt can try again (as the in-memory store does)', { todo: 'AUDIT: claim() returns the FAILED request as "existing"; there is no way to run it again with the same Idempotency-Key, but Flutter retries 5xx with the same key' }, async () => {
    const f = await fixture();
    const first = await store().claim(input(f, `ready-${RUN}-key-0001`));
    assert.equal(first.outcome, 'started');
    assert.equal(await store().fail({ id: first.request.id, leaseToken: first.request.leaseToken }, 'provider error'), true);

    const retry = await store().claim(input(f, `ready-${RUN}-key-0001`));
    assert.equal(retry.outcome, 'started', 'the retry should get a new attempt, not a permanent FAILED');
  });

  it('a failed attempt keeps exactly one user message', async () => {
    const f = await fixture();
    const key = `ready-${RUN}-key-0002`;
    const first = await store().claim(input(f, key));
    await store().fail({ id: first.request.id, leaseToken: first.request.leaseToken }, 'provider error');
    await store().claim(input(f, key)); // the retry
    const n = (await pool.query(`SELECT count(*)::int AS n FROM "Message" WHERE "conversationId" = $1 AND role = 'USER'`, [f.conversationId])).rows[0].n;
    assert.equal(n, 1, 'retries never store a second user message');
  });
});
