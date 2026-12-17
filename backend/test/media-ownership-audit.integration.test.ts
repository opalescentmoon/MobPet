// Audit: can one user attach another user's uploaded image to their own
// character? Everything else in the schema is protected by composite foreign
// keys; MediaAsset references are plain single-column foreign keys. Tests marked
// `todo` expose that gap (see AUDIT_REPORT.md) and do not fail the suite.
// NOTE: they encode ONE possible fix, a rule in the DATABASE (the insert fails with
// a foreign-key error). If you enforce ownership in the service layer instead
// (catalog images have ownerId NULL), replace them with service tests.
// Needs TEST_DATABASE_URL (migrated scratch database); each test is rolled back.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);
const FK = '23503';

describe('media asset ownership (audit)', { skip }, () => {
  let pool: pg.Pool;
  let db: pg.PoolClient;
  let n = 0;

  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 2 });
  });
  after(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    db = await pool.connect();
    await db.query('BEGIN');
  });
  afterEach(async () => {
    await db.query('ROLLBACK');
    db.release();
  });

  const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0].id as string;
  const user = () =>
    one(`INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,'h') RETURNING id`, [`own${++n}${RUN}`, `own${n}-${RUN}@example.com`]);
  const character = (ownerId: string) => one(`INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,'c',1) RETURNING id`, [ownerId]);
  const asset = (ownerId: string | null) =>
    one(
      `INSERT INTO "MediaAsset"("ownerId","storageProvider","storageKey","mimeType","fileSize","assetCategory") VALUES ($1,'LOCAL',$2,'image/png',1,'CHARACTER_AVATAR') RETURNING id`,
      [ownerId, `own-${++n}-${RUN}`],
    );

  /** Runs a statement and returns its SQLSTATE, or null when it succeeded. */
  async function sqlstate(sql: string, params: unknown[]): Promise<string | null> {
    await db.query('SAVEPOINT s');
    try {
      await db.query(sql, params);
      return null;
    } catch (error) {
      return (error as pg.DatabaseError).code ?? 'unknown';
    } finally {
      await db.query('ROLLBACK TO s');
    }
  }

  it('a user can use their own upload, and a catalog image (no owner), as a character avatar', async () => {
    const u = await user();
    const c = await character(u);
    assert.equal(await sqlstate('UPDATE "Character" SET "avatarAssetId" = $2 WHERE id = $1', [c, await asset(u)]), null);
    assert.equal(await sqlstate('UPDATE "Character" SET "avatarAssetId" = $2 WHERE id = $1', [c, await asset(null)]), null);
  });

  it('a character cannot use another user\'s upload as its avatar', { todo: 'AUDIT: Character.avatarAssetId is a plain FK to MediaAsset(id); ownership is not enforced' }, async () => {
    const a = await user();
    const b = await user();
    const cb = await character(b);
    assert.equal(await sqlstate('UPDATE "Character" SET "avatarAssetId" = $2 WHERE id = $1', [cb, await asset(a)]), FK);
  });

  it('a character cannot attach another user\'s upload as one of its assets', { todo: 'AUDIT: CharacterAsset.assetId is a plain FK to MediaAsset(id); ownership is not enforced' }, async () => {
    const a = await user();
    const b = await user();
    const cb = await character(b);
    assert.equal(
      await sqlstate(`INSERT INTO "CharacterAsset"("characterId","assetId","assetType") VALUES ($1,$2,'AVATAR')`, [cb, await asset(a)]),
      FK,
    );
  });

  it('a user cannot use another user\'s upload as their own profile picture', { todo: 'AUDIT: User.avatarAssetId is a plain FK to MediaAsset(id); ownership is not enforced' }, async () => {
    const a = await user();
    const b = await user();
    assert.equal(await sqlstate('UPDATE "User" SET "avatarAssetId" = $2 WHERE id = $1', [b, await asset(a)]), FK);
  });
});
