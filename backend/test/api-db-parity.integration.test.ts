// Audit: the chat API limits and the database CHECK limits must agree, so that a
// character the API accepts can be stored and a stored character can be sent
// back. Needs TEST_DATABASE_URL (a migrated scratch database). Every statement
// runs in a transaction that is rolled back.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import pg from 'pg';

import { CharacterProfileSchema } from '../src/routes/chat.routes.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);

/** API field -> database column, and the shared maximum length. */
const TEXT_LIMITS: [apiField: string, column: string, max: number][] = [
  ['name', 'name', 60],
  ['gender', 'gender', 40],
  ['bio', 'bio', 2000],
  ['personality', 'personality', 2000],
  ['userNickname', 'userNickname', 60],
  ['additionalInstructions', 'additionalPrompt', 4000],
];

describe('API limits match the database limits (audit)', { skip }, () => {
  let pool: pg.Pool;
  let db: pg.PoolClient;
  let owner: string;

  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 2 });
  });
  after(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    db = await pool.connect();
    await db.query('BEGIN');
    owner = (await db.query(`INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,'h') RETURNING id`, [`parity${RUN}`, `parity-${RUN}@example.com`])).rows[0].id;
  });
  afterEach(async () => {
    await db.query('ROLLBACK');
    db.release();
  });

  /** Inserts one character with the given column values; reports the SQLSTATE or null. */
  async function store(values: Record<string, unknown>): Promise<string | null> {
    const cols = { name: 'ok', ...values };
    const names = Object.keys(cols);
    await db.query('SAVEPOINT s');
    try {
      await db.query(
        `INSERT INTO "Character"("ownerId","slot",${names.map((n) => `"${n}"`).join(',')}) VALUES ($1,1,${names.map((_, i) => `$${i + 2}`).join(',')})`,
        [owner, ...Object.values(cols)],
      );
      return null;
    } catch (error) {
      return (error as pg.DatabaseError).code ?? 'unknown';
    } finally {
      await db.query('ROLLBACK TO s');
    }
  }

  for (const [apiField, column, max] of TEXT_LIMITS) {
    it(`${apiField}: ${max} characters are accepted by both, ${max + 1} are rejected by both`, async () => {
      const ok = 'x'.repeat(max);
      const tooLong = 'x'.repeat(max + 1);
      const profile = (value: string) => ({ name: 'M', [apiField]: value });

      assert.equal(CharacterProfileSchema.safeParse(profile(ok)).success, true, 'API accepts the maximum');
      assert.equal(await store({ [column]: ok }), null, 'database accepts the maximum');

      assert.equal(CharacterProfileSchema.safeParse(profile(tooLong)).success, false, 'API rejects one more');
      assert.equal(await store({ [column]: tooLong }), '23514', 'database CHECK rejects one more');
    });
  }

  it('styleRules: 30 rules are accepted by both, 31 are rejected by both', async () => {
    const thirty = Array(30).fill('r');
    const thirtyOne = Array(31).fill('r');
    assert.equal(CharacterProfileSchema.safeParse({ name: 'M', styleRules: thirty }).success, true);
    assert.equal(await store({ styleRules: thirty }), null);
    assert.equal(CharacterProfileSchema.safeParse({ name: 'M', styleRules: thirtyOne }).success, false);
    assert.equal(await store({ styleRules: thirtyOne }), '23514');
  });

  it('styleRules: a 500-character rule is accepted by the API list form and stored unchanged', async () => {
    const rule = 'y'.repeat(500);
    assert.equal(CharacterProfileSchema.safeParse({ name: 'M', styleRules: [rule] }).success, true);
    assert.equal(await store({ styleRules: [rule] }), null);
    // The 501st character is an API-only limit: a PostgreSQL CHECK cannot cap array elements cheaply.
    assert.equal(CharacterProfileSchema.safeParse({ name: 'M', styleRules: ['y'.repeat(501)] }).success, false);
  });

  it('a blank name is rejected by both', async () => {
    assert.equal(CharacterProfileSchema.safeParse({ name: '   ' }).success, false);
    assert.equal(await store({ name: '   ' }), '23514');
  });
});
