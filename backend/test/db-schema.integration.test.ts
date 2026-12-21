// Integration test for the database schema: proves that the ownership, dedupe
// and state constraints hold in a real PostgreSQL, using plain SQL (no Prisma
// runtime), one rolled-back transaction per test.
//
// Needs a SCRATCH database that already has the migrations applied. Never
// point this at a database with data you care about (the tests roll back, but
// do not rely on it):
//
//   createdb mobpet_test
//   DATABASE_URL=postgresql:///mobpet_test?host=/var/run/postgresql \
//     npx prisma db migrate --no-advance-ref
//   TEST_DATABASE_URL=postgresql:///mobpet_test?host=/var/run/postgresql \
//     npm test
//
// Skipped when TEST_DATABASE_URL is not set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, afterEach, describe, it } from 'node:test';

import { readFileSync } from 'node:fs';

import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';

const FK = '23503'; // foreign_key_violation (a missing / mismatched parent)
const RESTRICT = '23001'; // restrict_violation (deleting a parent that still has history)
const RUN = Math.random().toString(36).slice(2, 8);
const UNIQUE = '23505';
const CHECK = '23514';

describe('database schema constraints', { skip }, () => {
  let pool: pg.Pool;
  let db: pg.PoolClient;
  let n = 0;

  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 4 });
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

  // --- helpers -------------------------------------------------------------

  async function one(sql: string, params: unknown[] = []): Promise<string> {
    const { rows } = await db.query(sql, params);
    return rows[0].id as string;
  }
  // username (3-30, lower case, no "@") and passwordHash are required.
  const user = (email = `u${++n}-${RUN}@example.com`, username = `user${++n}${RUN}`) =>
    one('INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'hash\') RETURNING id', [username, email]);
  // A character needs a slot 1..3. This takes the owner's lowest free live slot,
  // so a fixture never trips the "max 3 characters" rule by accident.
  const FREE_SLOT = `(SELECT s FROM generate_series(1,3) s WHERE NOT EXISTS
      (SELECT 1 FROM "Character" x WHERE x."ownerId" = $1 AND x."deletedAt" IS NULL AND x."slot" = s) ORDER BY s LIMIT 1)`;
  const character = (ownerId: string) =>
    one(`INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,$2,${FREE_SLOT}) RETURNING id`, [ownerId, `c${++n}-${RUN}`]);
  const conversation = (userId: string, characterId: string) =>
    one('INSERT INTO "Conversation"("userId","characterId") VALUES ($1,$2) RETURNING id', [userId, characterId]);
  const message = (conversationId: string, role = 'USER', replyTo: string | null = null) =>
    one(
      `INSERT INTO "Message"("conversationId","role","content","safetyCategories","replyToMessageId")
       VALUES ($1,$2,'hi','{}',$3) RETURNING id`,
      [conversationId, role, replyTo],
    );
  const asset = (ownerId: string | null = null) =>
    one(
      `INSERT INTO "MediaAsset"("ownerId","storageProvider","storageKey","mimeType","fileSize","assetCategory")
       VALUES ($1,'LOCAL',$2,'image/png',10,'OTHER') RETURNING id`,
      [ownerId, `k${++n}-${RUN}`],
    );
  const clothing = (category = 'TOP') =>
    one('INSERT INTO "ClothingItem"("slug","name","category") VALUES ($1,$1,$2) RETURNING id', [`item${++n}-${RUN}`, category]);

  /** Runs a statement that must fail with the given SQLSTATE (and optional constraint). */
  async function violates(code: string, sql: string, params: unknown[] = [], constraint?: RegExp) {
    await db.query('SAVEPOINT sp');
    try {
      await db.query(sql, params);
      assert.fail(`expected SQLSTATE ${code}, but the statement succeeded`);
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      const e = error as pg.DatabaseError;
      assert.equal(e.code, code, `${e.message}`);
      if (constraint) assert.match(e.constraint ?? '', constraint);
    } finally {
      await db.query('ROLLBACK TO sp');
    }
  }

  /** A user with a character, a conversation and one user message. */
  async function chat() {
    const u = await user();
    const c = await character(u);
    const conv = await conversation(u, c);
    const m = await message(conv);
    return { u, c, conv, m };
  }

  const newRequest = (userId: string, conversationId: string, userMessageId: string, key = 'key-12345') =>
    db.query(
      `INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint")
       VALUES ($1,$2,$3,$4,'fp') RETURNING id`,
      [userId, conversationId, userMessageId, key],
    );

  // --- accounts ------------------------------------------------------------

  const rawUser = (username: string, email: string, hash: string | null = 'hash') =>
    db.query('INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,$3)', [username, email, hash]);

  it('emails must be stored lower-case and are unique', async () => {
    await violates(CHECK, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\')', [`ok${RUN}`, 'Mixed@Example.com'], /user_email_normalized/);
    await user('a@example.com');
    await violates(UNIQUE, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\')', [`other${RUN}`, 'a@example.com']);
  });

  it('an email must contain "@" (login tells it from a username that way)', async () => {
    await violates(CHECK, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,\'noatsign\',\'h\')', [`noat${RUN}`], /user_email_has_at/);
    await rawUser(`withat${RUN}`, `x${RUN}@y`);
  });

  it('password reset: attempts start at 0, and more than 5 wrong emails require a lock time', async () => {
    const u = await user();
    const row = async () => (await db.query('SELECT "passwordResetFailedAttempts" AS n, "passwordResetLockedUntil" AS until FROM "User" WHERE id = $1', [u])).rows[0];
    assert.deepEqual(await row(), { n: 0, until: null });
    // up to 5 wrong emails need no lock
    await db.query('UPDATE "User" SET "passwordResetFailedAttempts" = 5 WHERE id = $1', [u]);
    // the 6th wrong email cannot be counted without a lock time in the same statement
    await violates(CHECK, 'UPDATE "User" SET "passwordResetFailedAttempts" = 6 WHERE id = $1', [u], /user_reset_locked_after_5/);
    await db.query(`UPDATE "User" SET "passwordResetFailedAttempts" = 6, "passwordResetLockedUntil" = now() + interval '30 seconds' WHERE id = $1`, [u]);
    assert.equal((await row()).n, 6);
    assert.ok((await row()).until instanceof Date);
    await violates(CHECK, 'UPDATE "User" SET "passwordResetFailedAttempts" = -1 WHERE id = $1', [u], /user_reset_attempts_non_negative/);
    // a correct email resets the counter and clears the lock
    await db.query('UPDATE "User" SET "passwordResetFailedAttempts" = 0, "passwordResetLockedUntil" = NULL WHERE id = $1', [u]);
    assert.deepEqual(await row(), { n: 0, until: null });
  });

  // The exact statement documented in docs/database.md ("Password reset without email").
  // Inside this test's transaction now() is fixed, so "waiting" is simulated by moving the lock into the past.
  const WRONG_EMAIL = `
    UPDATE "User" SET
      "passwordResetFailedAttempts" = "passwordResetFailedAttempts" + 1,
      "passwordResetLockedUntil" = CASE WHEN "passwordResetFailedAttempts" + 1 > 5
        THEN now() + make_interval(secs => least(30 * power(2, "passwordResetFailedAttempts" - 5), 3600))
        ELSE "passwordResetLockedUntil" END
    WHERE id = $1 AND ("passwordResetLockedUntil" IS NULL OR "passwordResetLockedUntil" <= now())
    RETURNING "passwordResetFailedAttempts" AS n, extract(epoch FROM "passwordResetLockedUntil" - now())::int AS wait`;

  it('password reset: the wait after wrong emails grows 30 s, 1 min, 2 min ... up to a cap, and a locked user is refused', async () => {
    const u = await user();
    const wrong = async () => (await db.query(WRONG_EMAIL, [u])).rows[0] as { n: number; wait: number | null } | undefined;
    const waitOver = () => db.query(`UPDATE "User" SET "passwordResetLockedUntil" = now() - interval '1 second' WHERE id = $1`, [u]);
    // wrong emails 1 to 5: counted, no lock
    for (let i = 1; i <= 5; i++) assert.deepEqual(await wrong(), { n: i, wait: null });
    // 6th: locked for 30 s. While locked, another guess changes nothing (0 rows), so it cannot extend the lock or be counted
    assert.deepEqual(await wrong(), { n: 6, wait: 30 });
    assert.equal(await wrong(), undefined);
    // after waiting, each further wrong email waits twice as long, up to 1 hour
    const waits: number[] = [];
    for (let i = 0; i < 9; i++) {
      await waitOver();
      waits.push((await wrong())!.wait!);
    }
    assert.deepEqual(waits, [60, 120, 240, 480, 960, 1920, 3600, 3600, 3600]);
  });

  it('a password reset token is stored as a unique hash and goes away with the user', async () => {
    const u = await user();
    const add = (hash: string) => db.query(`INSERT INTO "PasswordResetToken"("userId","tokenHash","expiresAt") VALUES ($1,$2, now() + interval '15 minutes')`, [u, hash]);
    await add('reset-hash-1');
    await violates(UNIQUE, `INSERT INTO "PasswordResetToken"("userId","tokenHash","expiresAt") VALUES ($1,'reset-hash-1', now() + interval '15 minutes')`, [u]);
    await db.query('DELETE FROM "User" WHERE id = $1', [u]);
    assert.equal((await db.query('SELECT 1 FROM "PasswordResetToken" WHERE "tokenHash" = $1', ['reset-hash-1'])).rowCount, 0);
  });

  it('usernames are 3-30 lower-case characters without "@", and unique', async () => {
    const fresh = () => `e${++n}${RUN}@example.com`;
    // the boundaries are allowed
    await rawUser('abc', fresh());
    await rawUser('a'.repeat(30), fresh());
    // exactly one rule is broken in each case below
    await violates(CHECK, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\')', ['Alice', fresh()], /user_username_lowercase/);
    await violates(CHECK, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\')', ['ab', fresh()], /user_username_length/);
    await violates(CHECK, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\')', ['a'.repeat(31), fresh()], /user_username_length/);
    await violates(CHECK, 'INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\')', ['bob@home', fresh()], /user_username_no_at/);
    // unique
    await violates(UNIQUE, 'INSERT INTO "User"("username","email","passwordHash") VALUES (\'abc\',$1,\'h\')', [fresh()]);
  });

  it('username and password hash are required (there is no OAuth-only account)', async () => {
    await violates('23502', 'INSERT INTO "User"("email","passwordHash") VALUES ($1,\'h\')', [`n1${RUN}@example.com`]);
    await violates('23502', 'INSERT INTO "User"("username","email") VALUES ($1,$2)', [`nohash${RUN}`, `n2${RUN}@example.com`]);
  });

  it('session tokens are unique hashes and deleting the user purges credentials', async () => {
    const u = await user();
    await db.query(
      `INSERT INTO "Session"("userId","tokenHash","expiresAt") VALUES ($1,'h1', now() + interval '1 day')`,
      [u],
    );
    await violates(
      UNIQUE,
      `INSERT INTO "Session"("userId","tokenHash","expiresAt") VALUES ($1,'h1', now() + interval '1 day')`,
      [u],
    );
    await db.query('INSERT INTO "UserSettings"("userId") VALUES ($1)', [u]);
    const settings = await db.query('SELECT "theme","notificationEnabled","overlayEnabled","activeCharacterId" FROM "UserSettings" WHERE "userId" = $1', [u]);
    assert.deepEqual(settings.rows[0], { theme: 'SYSTEM', notificationEnabled: true, overlayEnabled: false, activeCharacterId: null });
    await db.query('DELETE FROM "User" WHERE id = $1', [u]); // nothing else references it
    assert.equal((await db.query('SELECT 1 FROM "Session" WHERE "userId" = $1', [u])).rowCount, 0);
  });

  // --- ownership -----------------------------------------------------------

  it('a conversation cannot use a character owned by another user', async () => {
    const owner = await user();
    const other = await user();
    const c = await character(owner);
    await violates(FK, 'INSERT INTO "Conversation"("userId","characterId") VALUES ($1,$2)', [other, c], /Conversation_characterId_userId_fkey/);
    await conversation(owner, c); // the owner can
  });

  it('a user can have several conversations with the same character', async () => {
    const u = await user();
    const c = await character(u);
    await conversation(u, c);
    await conversation(u, c);
    assert.equal((await db.query('SELECT 1 FROM "Conversation" WHERE "userId" = $1', [u])).rowCount, 2);
  });

  it('a message can only reply to a message of the same conversation', async () => {
    const { u, c, conv, m } = await chat();
    const other = await conversation(u, c);
    await violates(
      FK,
      `INSERT INTO "Message"("conversationId","role","content","safetyCategories","replyToMessageId") VALUES ($1,'ASSISTANT','x','{}',$2)`,
      [other, m],
      /Message_replyToMessageId_conversationId_fkey/,
    );
    await message(conv, 'ASSISTANT', m);
    await violates(CHECK, `UPDATE "Message" SET "replyToMessageId" = id WHERE id = $1`, [m], /message_not_reply_to_self/);
  });

  it('memories are scoped to the character and its owner', async () => {
    const { u, c, conv } = await chat();
    const intruder = await user();
    const insert = (uid: string, cid: string, src: string | null) =>
      db.query(
        `INSERT INTO "CharacterMemory"("characterId","userId","category","content","sourceConversationId")
         VALUES ($1,$2,'INTEREST','likes tea',$3)`,
        [cid, uid, src],
      );
    await insert(u, c, conv);
    // another user cannot attach a memory to this character
    await violates(FK, `INSERT INTO "CharacterMemory"("characterId","userId","category","content") VALUES ($1,$2,'INTEREST','x')`, [c, intruder]);
    // the source conversation must be with the same character
    const c2 = await character(u);
    const conv2 = await conversation(u, c2);
    await violates(FK, `INSERT INTO "CharacterMemory"("characterId","userId","category","content","sourceConversationId") VALUES ($1,$2,'INTEREST','x',$3)`, [c, u, conv2]);
    await violates(CHECK, `INSERT INTO "CharacterMemory"("characterId","userId","category","content","importance") VALUES ($1,$2,'INTEREST','x',101)`, [c, u], /memory_importance_range/);
    await violates(CHECK, `INSERT INTO "CharacterMemory"("characterId","userId","category","content","confidence") VALUES ($1,$2,'INTEREST','x',1.5)`, [c, u], /memory_confidence_range/);
  });

  it('memory sources must stay inside the memory\'s character and the message\'s conversation', async () => {
    const { u, c, conv, m } = await chat();
    const mem = await one(
      `INSERT INTO "CharacterMemory"("characterId","userId","category","content") VALUES ($1,$2,'OTHER','x') RETURNING id`,
      [c, u],
    );
    const src = (conversationId: string | null, messageId: string | null, type = 'MESSAGE') =>
      db.query(
        `INSERT INTO "MemorySource"("memoryId","characterId","conversationId","messageId","sourceType") VALUES ($1,$2,$3,$4,$5)`,
        [mem, c, conversationId, messageId, type],
      );
    await src(conv, m);
    // a message without its conversation would skip the composite FK entirely
    await violates(CHECK, `INSERT INTO "MemorySource"("memoryId","characterId","messageId","sourceType") VALUES ($1,$2,$3,'MESSAGE')`, [mem, c, m], /memory_source_message_needs_conversation/);
    const otherChar = await character(u);
    const otherConv = await conversation(u, otherChar);
    await violates(FK, `INSERT INTO "MemorySource"("memoryId","characterId","conversationId","sourceType") VALUES ($1,$2,$3,'CONVERSATION')`, [mem, c, otherConv]);
    // history is protected: the message cannot be hard-deleted while it is a memory source
    await violates(RESTRICT, 'DELETE FROM "Message" WHERE id = $1', [m]);
  });

  // --- generation requests / idempotency -----------------------------------

  it('one request per submission; the idempotency key is unique per user', async () => {
    const { u, conv, m } = await chat();
    await newRequest(u, conv, m);
    await violates(UNIQUE, `INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint") VALUES ($1,$2,$3,'key-12345','fp')`, [u, conv, m]);
    const m2 = await message(conv);
    await violates(UNIQUE, `INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint") VALUES ($1,$2,$3,'key-12345','fp')`, [u, conv, m2], /idempotencyKey/);
    await newRequest(u, conv, m2, 'key-other-1');
  });

  it('the same key may be used by different users without colliding', async () => {
    const a = await chat();
    const b = await chat();
    await newRequest(a.u, a.conv, a.m, 'shared-key-1');
    await newRequest(b.u, b.conv, b.m, 'shared-key-1');
  });

  it('a request cannot reference a conversation of another user or a message of another conversation', async () => {
    const a = await chat();
    const b = await chat();
    await violates(FK, `INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint") VALUES ($1,$2,$3,'k-aaaaaaa','fp')`, [b.u, a.conv, a.m]);
    await violates(FK, `INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint") VALUES ($1,$2,$3,'k-bbbbbbb','fp')`, [a.u, a.conv, b.m]);
  });

  it('a request completes exactly once, with a reply from its own conversation', async () => {
    const { u, c, conv, m } = await chat();
    const { rows } = await newRequest(u, conv, m);
    const id = rows[0].id as string;
    const reply = await message(conv, 'ASSISTANT', m);
    // a reply without COMPLETED, and COMPLETED without a reply, are both refused
    await violates(CHECK, `UPDATE "GenerationRequest" SET "assistantMessageId" = $2 WHERE id = $1`, [id, reply], /generation_reply_iff_completed/);
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='COMPLETED', "completedAt"=now() WHERE id = $1`, [id], /generation_reply_iff_completed/);
    await db.query(`UPDATE "GenerationRequest" SET "status"='COMPLETED', "completedAt"=now(), "assistantMessageId"=$2 WHERE id = $1`, [id, reply]);
    // the reply cannot be claimed by a second request
    const m2 = await message(conv);
    const second = (await newRequest(u, conv, m2, 'key-second-1')).rows[0].id as string;
    await violates(UNIQUE, `UPDATE "GenerationRequest" SET "status"='COMPLETED', "completedAt"=now(), "assistantMessageId"=$2 WHERE id = $1`, [second, reply]);
    // a reply from a different conversation is refused
    const other = await conversation(u, c);
    const foreign = await message(other, 'ASSISTANT');
    await violates(FK, `UPDATE "GenerationRequest" SET "status"='COMPLETED', "completedAt"=now(), "assistantMessageId"=$2 WHERE id = $1`, [second, foreign]);
  });

  it('a cancelled request records when it was cancelled and can never carry a reply', async () => {
    const { u, conv, m } = await chat();
    const id = (await newRequest(u, conv, m)).rows[0].id as string;
    const reply = await message(conv, 'ASSISTANT', m);
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='CANCELLED' WHERE id = $1`, [id], /generation_cancelled_has_timestamp/);
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='CANCELLED', "cancelledAt"=now(), "assistantMessageId"=$2 WHERE id = $1`, [id, reply], /generation_reply_iff_completed/);
    await db.query(`UPDATE "GenerationRequest" SET "status"='CANCELLED', "cancelledAt"=now() WHERE id = $1`, [id]);
  });

  it('status values are restricted', async () => {
    const { u, conv, m } = await chat();
    const id = (await newRequest(u, conv, m)).rows[0].id as string;
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='DONE' WHERE id = $1`, [id]);
  });

  it('concurrent retries of one submission start exactly one generation', async () => {
    // Needs committed rows so that separate connections can race. The
    // fixture is removed in `finally`, children first (history FKs are RESTRICT).
    await db.query('ROLLBACK');
    const key = `race-${RUN}`;
    const email = `race-${RUN}@example.com`;
    let userId: string | undefined;
    try {
      userId = (await pool.query('INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,\'h\') RETURNING id', [`race${RUN}`, email])).rows[0].id;
      const charId = (await pool.query('INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'r\',1) RETURNING id', [userId])).rows[0].id;
      const conv = (await pool.query('INSERT INTO "Conversation"("userId","characterId") VALUES ($1,$2) RETURNING id', [userId, charId])).rows[0].id;
      const msg = (await pool.query(`INSERT INTO "Message"("conversationId","role","content") VALUES ($1,'USER','hi') RETURNING id`, [conv])).rows[0].id;
      const claim = async () => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await c.query(
            `INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint")
             VALUES ($1,$2,$3,$4,'fp') ON CONFLICT ("userId","idempotencyKey") DO NOTHING RETURNING id`,
            [userId, conv, msg, key],
          );
          await new Promise((resolve) => setTimeout(resolve, 50)); // keep the row lock while the others try
          await c.query('COMMIT');
          return r.rowCount === 1;
        } finally {
          c.release();
        }
      };
      const results = await Promise.all([claim(), claim(), claim()]);
      assert.equal(results.filter(Boolean).length, 1, 'exactly one retry wins the right to generate');
      assert.equal((await pool.query('SELECT 1 FROM "GenerationRequest" WHERE "idempotencyKey" = $1', [key])).rowCount, 1);
    } finally {
      if (userId) {
        await pool.query('DELETE FROM "GenerationRequest" WHERE "userId" = $1', [userId]);
        await pool.query('DELETE FROM "Message" WHERE "conversationId" IN (SELECT id FROM "Conversation" WHERE "userId" = $1)', [userId]);
        await pool.query('DELETE FROM "Conversation" WHERE "userId" = $1', [userId]);
        await pool.query('DELETE FROM "Character" WHERE "ownerId" = $1', [userId]);
        await pool.query('DELETE FROM "User" WHERE id = $1', [userId]);
      }
      await db.query('BEGIN'); // afterEach rolls this back
    }
  });

  // --- history is protected ------------------------------------------------

  it('history is never removed by a cascade', async () => {
    const { u, c, conv } = await chat();
    await violates(RESTRICT, 'DELETE FROM "Conversation" WHERE id = $1', [conv]); // has messages
    await violates(RESTRICT, 'DELETE FROM "Character" WHERE id = $1', [c]); // has conversations
    await violates(RESTRICT, 'DELETE FROM "User" WHERE id = $1', [u]); // has characters
  });

  it('a primary asset is unique per character and asset type', async () => {
    const u = await user();
    const c = await character(u);
    const add = (assetId: string, type: string, primary: boolean) =>
      db.query('INSERT INTO "CharacterAsset"("characterId","assetId","assetType","isPrimary") VALUES ($1,$2,$3,$4)', [c, assetId, type, primary]);
    await add(await asset(u), 'AVATAR', true);
    await add(await asset(u), 'AVATAR', false);
    await add(await asset(u), 'EXPRESSION', true);
    await violates(UNIQUE, 'INSERT INTO "CharacterAsset"("characterId","assetId","assetType","isPrimary") VALUES ($1,$2,\'AVATAR\',true)', [c, await asset(u)], /character_asset_one_primary/);
  });

  it('storage keys are unique per provider; asset metadata is sane', async () => {
    await db.query(`INSERT INTO "MediaAsset"("storageProvider","storageKey","mimeType","fileSize","assetCategory") VALUES ('S3','a','image/png',1,'OTHER')`);
    await violates(UNIQUE, `INSERT INTO "MediaAsset"("storageProvider","storageKey","mimeType","fileSize","assetCategory") VALUES ('S3','a','image/png',1,'OTHER')`);
    await db.query(`INSERT INTO "MediaAsset"("storageProvider","storageKey","mimeType","fileSize","assetCategory") VALUES ('LOCAL','a','image/png',1,'OTHER')`);
    await violates(CHECK, `INSERT INTO "MediaAsset"("storageProvider","storageKey","mimeType","fileSize","assetCategory") VALUES ('LOCAL','b','image/png',-1,'OTHER')`);
  });

  // --- wardrobe ------------------------------------------------------------

  async function wardrobe() {
    const u = await user();
    const c = await character(u);
    const top = await clothing('TOP');
    const outfit = await one('INSERT INTO "Outfit"("characterId","name") VALUES ($1,\'Casual\') RETURNING id', [c]);
    return { u, c, top, outfit };
  }
  const wear = (outfit: string, c: string, item: string, category: string, slot: string) =>
    db.query(
      'INSERT INTO "OutfitItem"("outfitId","characterId","clothingItemId","category","slot") VALUES ($1,$2,$3,$4,$5)',
      [outfit, c, item, category, slot],
    );

  it('an outfit holds one item per slot, and any catalog item can be worn without owning or unlocking it', async () => {
    const { u, c, top, outfit } = await wardrobe();
    await wear(outfit, c, top, 'TOP', 'TOP');
    await violates(UNIQUE, 'INSERT INTO "OutfitItem"("outfitId","characterId","clothingItemId","category","slot") VALUES ($1,$2,$3,\'TOP\',\'TOP\')', [outfit, c, top]);
    // an item nobody "owns" or "unlocked" can be worn at once
    const hair = await clothing('HAIRSTYLE');
    await wear(outfit, c, hair, 'HAIRSTYLE', 'HAIRSTYLE');
    // the same catalog item can be worn by another character too
    const c2 = await character(u);
    const outfit2 = await one('INSERT INTO "Outfit"("characterId","name") VALUES ($1,\'Other\') RETURNING id', [c2]);
    await wear(outfit2, c2, top, 'TOP', 'TOP');
    // but an outfit's items still carry the outfit's own character
    await violates(FK, 'INSERT INTO "OutfitItem"("outfitId","characterId","clothingItemId","category","slot") VALUES ($1,$2,$3,\'BOTTOM\',\'BOTTOM\')', [outfit2, c, await clothing('BOTTOM')]);
  });

  it('OutfitItem.clothingItemId is indexed (an index that starts with it)', async () => {
    const { rows } = await db.query(
      `SELECT i.indexrelid::regclass::text AS name,
              (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]) AS first_col
       FROM pg_index i WHERE i.indrelid = '"OutfitItem"'::regclass`);
    assert.ok(rows.some((r) => r.first_col === 'clothingItemId'), `indexes: ${JSON.stringify(rows)}`);
  });

  it('an item must fit its slot and match its catalog category', async () => {
    const { c, outfit } = await wardrobe();
    const hat = await clothing('ACCESSORY');
    await violates(CHECK, 'INSERT INTO "OutfitItem"("outfitId","characterId","clothingItemId","category","slot") VALUES ($1,$2,$3,\'ACCESSORY\',\'TOP\')', [outfit, c, hat], /outfit_item_slot_fits_category/);
    await violates(FK, 'INSERT INTO "OutfitItem"("outfitId","characterId","clothingItemId","category","slot") VALUES ($1,$2,$3,\'TOP\',\'TOP\')', [outfit, c, hat]); // lies about the category
    await wear(outfit, c, hat, 'ACCESSORY', 'ACCESSORY_1');
  });

  it('equip = one outfit per character, and only the character\'s own outfit', async () => {
    const { u, c, outfit } = await wardrobe();
    await db.query('INSERT INTO "EquippedOutfit"("characterId","outfitId") VALUES ($1,$2)', [c, outfit]);
    await violates(UNIQUE, 'INSERT INTO "EquippedOutfit"("characterId","outfitId") VALUES ($1,$2)', [c, outfit]);
    const c2 = await character(u);
    await violates(FK, 'INSERT INTO "EquippedOutfit"("characterId","outfitId") VALUES ($1,$2)', [c2, outfit]);
    // deleting the outfit unequips it
    await db.query('DELETE FROM "Outfit" WHERE id = $1', [outfit]);
    assert.equal((await db.query('SELECT 1 FROM "EquippedOutfit" WHERE "characterId" = $1', [c])).rowCount, 0);
  });

  // --- safety and configuration --------------------------------------------

  it('a crisis contact cannot be marked verified without evidence', async () => {
    const insert = (verified: boolean, source: string | null, at: string | null) =>
      db.query(
        `INSERT INTO "CrisisContact"("name","phoneNumber","region","countryCode","isVerified","verificationSource","verifiedAt")
         VALUES ('Line',$1,'Indonesia','ID',$2,$3,$4)`,
        [`+62${++n}`, verified, source, at],
      );
    await insert(false, null, null);
    await violates(CHECK, `INSERT INTO "CrisisContact"("name","phoneNumber","region","countryCode","isVerified") VALUES ('x','1','r','ID',true)`, [], /crisis_contact_verified_has_evidence/);
    await violates(CHECK, `INSERT INTO "CrisisContact"("name","phoneNumber","region","countryCode") VALUES ('x','2','r','id')`, [], /crisis_contact_country_code/);
    await insert(true, 'ministry of health website', '2026-01-01T00:00:00Z');
  });

  it('safety events keep categories and actions, never block, and survive message purges', async () => {
    const { u, conv, m } = await chat();
    const req = (await newRequest(u, conv, m)).rows[0].id as string;
    await db.query(
      `INSERT INTO "SafetyEvent"("userId","conversationId","messageId","generationRequestId","categories","actionsTaken")
       VALUES ($1,$2,$3,$4,'{safety_sensitive}','{SAFETY_INSTRUCTIONS_APPLIED,CRISIS_RESOURCES_SHOWN}')`,
      [u, conv, m, req],
    );
    await violates(UNIQUE, `INSERT INTO "SafetyEvent"("generationRequestId","categories","actionsTaken") VALUES ($1,'{}','{}')`, [req]);
    await violates(CHECK, `INSERT INTO "SafetyEvent"("categories","actionsTaken") VALUES ('{}','{BLOCKED}')`); // there is no blocking action
  });

  it('application configuration keys are unique JSON documents', async () => {
    await db.query(`INSERT INTO "AppConfiguration"("key","value") VALUES ('feature.flags','{"wardrobe":true}')`);
    await violates(UNIQUE, `INSERT INTO "AppConfiguration"("key","value") VALUES ('feature.flags','{}')`);
  });

  // --- catalog data stays separate from user data --------------------------

  it('customising a character never changes its template', async () => {
    const u = await user();
    const t = await one(
      `INSERT INTO "CharacterTemplate"("slug","name","defaultBio","defaultStyleRules","category","isPublished") VALUES ('mochi','Mochi','tiny','{cute}','pet',true) RETURNING id`,
    );
    const c = await one(
      `INSERT INTO "Character"("ownerId","templateId","name","bio","styleRules","slot") VALUES ($1,$2,'My Mochi','changed','{rude}',1) RETURNING id`,
      [u, t],
    );
    const tpl = (await db.query('SELECT "defaultBio","defaultStyleRules" FROM "CharacterTemplate" WHERE id=$1', [t])).rows[0];
    assert.deepEqual(tpl, { defaultBio: 'tiny', defaultStyleRules: ['cute'] });
    // retiring a template keeps the users' characters
    await db.query('DELETE FROM "CharacterTemplate" WHERE id = $1', [t]);
    assert.equal((await db.query('SELECT "templateId" FROM "Character" WHERE id=$1', [c])).rows[0].templateId, null);
  });

  it('prompt versions are numbered per character', async () => {
    const u = await user();
    const c = await character(u);
    const add = (v: number) =>
      db.query(`INSERT INTO "CharacterPromptVersion"("characterId","version","bioSnapshot","personalitySnapshot","styleRulesSnapshot") VALUES ($1,$2,'b','p','{}')`, [c, v]);
    await add(1);
    await add(2);
    await violates(UNIQUE, `INSERT INTO "CharacterPromptVersion"("characterId","version","bioSnapshot","personalitySnapshot","styleRulesSnapshot") VALUES ($1,2,'b','p','{}')`, [c]);
    await violates(CHECK, `INSERT INTO "CharacterPromptVersion"("characterId","version","bioSnapshot","personalitySnapshot","styleRulesSnapshot") VALUES ($1,0,'b','p','{}')`, [c]);
  });

  // --- additions: provenance, GenerationRequest rules, limits, deletion -----

  it('a memory source cannot point at an unrelated message', async () => {
    const { u, c, conv, m } = await chat();
    const mem = await one(`INSERT INTO "CharacterMemory"("characterId","userId","category","content") VALUES ($1,$2,'OTHER','x') RETURNING id`, [c, u]);
    // a message of another conversation, claimed as if it were in `conv`
    const c2 = await character(u);
    const otherConv = await conversation(u, c2);
    const unrelated = await message(otherConv);
    await violates(FK, `INSERT INTO "MemorySource"("memoryId","characterId","conversationId","messageId","sourceType") VALUES ($1,$2,$3,$4,'MESSAGE')`, [mem, c, conv, unrelated], /MemorySource_messageId_conversationId_fkey/);
    // a message from another USER's conversation, with that conversation named, fails on the character link
    const stranger = await user();
    const strangerChar = await character(stranger);
    const strangerConv = await conversation(stranger, strangerChar);
    const strangerMsg = await message(strangerConv);
    await violates(FK, `INSERT INTO "MemorySource"("memoryId","characterId","conversationId","messageId","sourceType") VALUES ($1,$2,$3,$4,'MESSAGE')`, [mem, c, strangerConv, strangerMsg], /MemorySource_conversationId_characterId_fkey/);
    await db.query(`INSERT INTO "MemorySource"("memoryId","characterId","conversationId","messageId","sourceType") VALUES ($1,$2,$3,$4,'MESSAGE')`, [mem, c, conv, m]);
  });

  it('COMPLETED needs a linked reply in the same statement: reply first, then one UPDATE', async () => {
    const { u, conv, m } = await chat();
    const id = (await newRequest(u, conv, m)).rows[0].id as string;
    // the status alone cannot change (the CHECK is immediate) ...
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='COMPLETED', "completedAt"=now() WHERE id = $1`, [id], /generation_reply_iff_completed/);
    // ... so the reply is inserted first and linked by the same UPDATE
    const reply = await message(conv, 'ASSISTANT', m);
    await db.query(`UPDATE "GenerationRequest" SET "status"='COMPLETED', "assistantMessageId"=$2, "completedAt"=now() WHERE id=$1 AND "status" IN ('PENDING','PROCESSING')`, [id, reply]);
    const row = (await db.query('SELECT status, "assistantMessageId" FROM "GenerationRequest" WHERE id=$1', [id])).rows[0];
    assert.deepEqual(row, { status: 'COMPLETED', assistantMessageId: reply });
  });

  it('a lost completion race matches zero rows, and a rolled-back reply leaves nothing', async () => {
    const { u, conv, m } = await chat();
    const id = (await newRequest(u, conv, m)).rows[0].id as string;
    await db.query(`UPDATE "GenerationRequest" SET "status"='CANCEL_REQUESTED' WHERE id=$1`, [id]);
    await db.query('SAVEPOINT late');
    const reply = await message(conv, 'ASSISTANT', m);
    const r = await db.query(
      `UPDATE "GenerationRequest" SET "status"='COMPLETED', "assistantMessageId"=$2, "completedAt"=now() WHERE id=$1 AND "status" IN ('PENDING','PROCESSING')`,
      [id, reply],
    );
    assert.equal(r.rowCount, 0);
    await db.query('ROLLBACK TO late'); // what the store does by throwing
    assert.equal((await db.query(`SELECT 1 FROM "Message" WHERE "conversationId"=$1 AND role='ASSISTANT'`, [conv])).rowCount, 0);
  });

  it('a PROCESSING request must hold a lease, and the fingerprint cannot be empty', async () => {
    const { u, conv, m } = await chat();
    const id = (await newRequest(u, conv, m)).rows[0].id as string;
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='PROCESSING' WHERE id=$1`, [id], /generation_processing_has_lease/);
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='PROCESSING', "startedAt"=now() WHERE id=$1`, [id], /generation_processing_has_lease/);
    // a lease without a fencing token is refused too
    await violates(CHECK, `UPDATE "GenerationRequest" SET "status"='PROCESSING', "startedAt"=now(), "leaseExpiresAt"=now() + interval '1 minute' WHERE id=$1`, [id], /generation_processing_has_token/);
    await db.query(`UPDATE "GenerationRequest" SET "status"='PROCESSING', "startedAt"=now(), "leaseExpiresAt"=now() + interval '1 minute', "leaseToken"=gen_random_uuid() WHERE id=$1`, [id]);
    await violates(CHECK, `UPDATE "GenerationRequest" SET "requestFingerprint"='' WHERE id=$1`, [id], /generation_fingerprint_not_empty/);
  });

  // Write isolation only: the database refuses a foreign write. Read isolation (filtering by
  // (id, userId)) is the service's job; see docs/database.md section 14.
  it('a user cannot write into another user\'s conversation (composite key)', async () => {
    const a = await chat();
    const b = await chat();
    await violates(FK, 'INSERT INTO "GenerationRequest"("userId","conversationId","userMessageId","idempotencyKey","requestFingerprint") VALUES ($1,$2,$3,\'k-intruder\',\'fp\')', [b.u, a.conv, a.m], /GenerationRequest_conversationId_userId_fkey/);
  });

  it('character fields respect the same limits as the chat API', async () => {
    const u = await user();
    const ins = (cols: string, vals: unknown[]) =>
      db.query(`INSERT INTO "Character"("ownerId","name","slot"${cols}) VALUES ($1,'ok',1${vals.map((_, i) => `,$${i + 2}`).join('')})`, [u, ...vals]);
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,$2,1)', [u, 'x'.repeat(61)], /character_profile_limits/);
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot","bio") VALUES ($1,\'ok\',1,$2)', [u, 'x'.repeat(801)], /character_profile_limits/);
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot","styleRules") VALUES ($1,\'ok\',1,$2)', [u, Array(31).fill('r')], /character_profile_limits/);
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot","additionalPrompt") VALUES ($1,\'ok\',1,$2)', [u, 'x'.repeat(4001)], /character_profile_limits/);
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot","personality") VALUES ($1,\'ok\',1,$2)', [u, 'x'.repeat(501)], /character_profile_limits/);
    await ins(',"styleRules","bio","personality"', [Array(30).fill('r'), 'x'.repeat(800), 'x'.repeat(500)]);
  });

  it('style rules keep every entry, order and special characters unchanged', async () => {
    const u = await user();
    const rules = ['Short, cute chat messages', 'Calls {{user}} by their nickname', 'multi\nline "quoted" rule', 'emoji \u{1F43E}'];
    const id = await one('INSERT INTO "Character"("ownerId","name","slot","styleRules") VALUES ($1,\'k\',1,$2) RETURNING id', [u, rules]);
    assert.deepEqual((await db.query('SELECT "styleRules" FROM "Character" WHERE id=$1', [id])).rows[0].styleRules, rules);
  });

  // --- at most 3 characters per user ---------------------------------------

  it('a user can have at most 3 live characters (slots 1..3, each used once)', async () => {
    const u = await user();
    const add = (slot: number) => db.query('INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,$2,$3)', [u, `s${slot}-${++n}`, slot]);
    await add(1);
    await add(2);
    await add(3);
    // a 4th character has nowhere to go: slot 4 is out of range, 1..3 are taken
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'fourth\',4)', [u], /character_slot_range/);
    await violates(CHECK, 'INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'zero\',0)', [u], /character_slot_range/);
    for (const slot of [1, 2, 3]) {
      await violates(UNIQUE, 'INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'fourth\',$2)', [u, slot], /character_owner_slot_unique/);
    }
    // the limit is per user
    const other = await user();
    await db.query('INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'mine\',1)', [other]);
  });

  it('archived characters keep their slot; deleted ones free it', async () => {
    const u = await user();
    const c = await one('INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'one\',1) RETURNING id', [u]);
    const again = () => db.query('INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'next\',1)', [u]);
    await db.query('UPDATE "Character" SET "isArchived" = true WHERE id = $1', [c]);
    await violates(UNIQUE, 'INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,\'next\',1)', [u], /character_owner_slot_unique/);
    await db.query('UPDATE "Character" SET "deletedAt" = now() WHERE id = $1', [c]);
    await again(); // the slot is free again
    // the deleted row is still there as history, and does not count
    assert.equal((await db.query('SELECT count(*)::int AS n FROM "Character" WHERE "ownerId" = $1', [u])).rows[0].n, 2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM "Character" WHERE "ownerId" = $1 AND "deletedAt" IS NULL', [u])).rows[0].n, 1);
  });

  // --- the active character and the overlay --------------------------------

  it('the active character must belong to the same user', async () => {
    const owner = await user();
    const other = await user();
    const c = await character(owner);
    await db.query('INSERT INTO "UserSettings"("userId","activeCharacterId","overlayEnabled") VALUES ($1,$2,true)', [owner, c]);
    // another user cannot point at this character
    await violates(FK, 'INSERT INTO "UserSettings"("userId","activeCharacterId") VALUES ($1,$2)', [other, c], /UserSettings_activeCharacterId_userId_fkey/);
    // an unset active character is fine, and the overlay is off by default
    await db.query('INSERT INTO "UserSettings"("userId") VALUES ($1)', [other]);
    const row = (await db.query('SELECT "overlayEnabled", "activeCharacterId" FROM "UserSettings" WHERE "userId" = $1', [other])).rows[0];
    assert.deepEqual(row, { overlayEnabled: false, activeCharacterId: null });
    // switching an existing row to someone else's character is refused too
    await violates(FK, 'UPDATE "UserSettings" SET "activeCharacterId" = $2 WHERE "userId" = $1', [other, c], /UserSettings_activeCharacterId_userId_fkey/);
  });

  it('an active character cannot be hard-deleted until the app clears it', async () => {
    const u = await user();
    const c = await character(u);
    await db.query('INSERT INTO "UserSettings"("userId","activeCharacterId") VALUES ($1,$2)', [u, c]);
    await violates(RESTRICT, 'DELETE FROM "Character" WHERE id = $1', [c]);
    // soft deletion is NOT noticed by the foreign key: the app must clear the field itself
    await db.query('UPDATE "Character" SET "deletedAt" = now() WHERE id = $1', [c]);
    assert.equal((await db.query('SELECT "activeCharacterId" FROM "UserSettings" WHERE "userId" = $1', [u])).rows[0].activeCharacterId, c);
    await db.query('UPDATE "UserSettings" SET "activeCharacterId" = NULL WHERE "userId" = $1', [u]);
    await db.query('DELETE FROM "Character" WHERE id = $1', [c]);
  });

  it('deletion follows the documented policy', async () => {
    // SET NULL: a safety event outlives the user it was about
    const lone = await user();
    await db.query(`INSERT INTO "SafetyEvent"("userId","categories","actionsTaken") VALUES ($1,'{safety_sensitive}','{CRISIS_RESOURCES_SHOWN}')`, [lone]);
    await db.query('DELETE FROM "User" WHERE id = $1', [lone]);
    const kept = await db.query(`SELECT "userId" FROM "SafetyEvent" WHERE categories = '{safety_sensitive}' AND "userId" IS NULL`);
    assert.ok(kept.rowCount! >= 1);
    // CASCADE: outfit items go with their outfit
    const { c, top, outfit } = await wardrobe();
    await wear(outfit, c, top, 'TOP', 'TOP');
    await db.query('DELETE FROM "Outfit" WHERE id = $1', [outfit]);
    assert.equal((await db.query('SELECT 1 FROM "OutfitItem" WHERE "outfitId" = $1', [outfit])).rowCount, 0);
    // RESTRICT: a catalog item that an outfit still uses cannot be removed
    const outfit2 = await one('INSERT INTO "Outfit"("characterId","name") VALUES ($1,\'Again\') RETURNING id', [c]);
    await wear(outfit2, c, top, 'TOP', 'TOP');
    await violates(RESTRICT, 'DELETE FROM "ClothingItem" WHERE id = $1', [top]);
    // RESTRICT: a message that a generation request points at stays
    const chatRow = await chat();
    await newRequest(chatRow.u, chatRow.conv, chatRow.m);
    await violates(RESTRICT, 'DELETE FROM "Message" WHERE id = $1', [chatRow.m]);
  });

  // --- the live database must match docs/database.md ------------------------

  it('the database matches docs/database.md (tables, composite keys, delete policies)', async () => {
    const doc = readFileSync(new URL('../docs/database.md', import.meta.url), 'utf8');
    // only the modules table: from its heading to the first line that is not a table row
    const afterHeading = doc.slice(doc.indexOf('## 2. Modules and tables'));
    const section2 = afterHeading.split('\n').filter((line) => line.startsWith('| ')).join('\n').split('| A. Auth')[1] ?? '';
    const tableEnd = section2.indexOf('| G. Safety and config');
    const section2Rows = '| A. Auth' + section2.slice(0, section2.indexOf('\n', tableEnd));
    const documented = [...section2Rows.matchAll(/`([A-Z][A-Za-z]+)`/g)].map((m) => m[1]).filter((n) => n !== 'Prisma');
    const actual = (await db.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`)).rows.map((r) => r.table_name as string);
    assert.deepEqual([...new Set(documented)].sort(), actual.sort(), 'documented tables == real tables');

    // every composite FK listed in section 3, as "Child(cols) -> Parent(cols)"
    const section3 = doc.slice(doc.indexOf('## 3. Ownership rules'), doc.indexOf('### What the database cannot enforce'));
    const documentedFks = new Set<string>();
    for (const m of section3.matchAll(/`([A-Za-z]+)\(([A-Za-z, ]+)\)\s*->\s*([A-Za-z]+)\(([A-Za-z, ]+)\)`/g)) {
      documentedFks.add(`${m[1]}(${m[2].replace(/\s/g, '')})->${m[3]}(${m[4].replace(/\s/g, '')})`);
    }
    const real = await db.query(`
      SELECT c.conrelid::regclass::text AS child, p.relname AS parent,
             (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS ccols,
             (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS pcols
      FROM pg_constraint c JOIN pg_class p ON p.oid = c.confrelid
      WHERE c.contype = 'f' AND array_length(c.conkey, 1) > 1`);
    const realFks = new Set(real.rows.map((r) => `${String(r.child).replace(/"/g, '')}(${r.ccols})->${r.parent}(${r.pcols})`));
    assert.equal(realFks.size, 15, 'the doc header says 15 composite foreign keys');
    for (const fk of documentedFks) assert.ok(realFks.has(fk), `documented composite FK is missing from the database: ${fk}`);
    for (const fk of realFks) assert.ok(documentedFks.has(fk), `composite FK exists but is not documented: ${fk}`);

    // delete policies stated in section 4 for a sample of edges
    const policy = async (child: string, parent: string) =>
      (await db.query(
        `SELECT DISTINCT c.confdeltype d FROM pg_constraint c WHERE c.contype='f' AND c.conrelid=$1::regclass AND c.confrelid=$2::regclass`,
        [`"${child}"`, `"${parent}"`],
      )).rows.map((r) => r.d as string).sort().join('');
    assert.equal(await policy('Session', 'User'), 'c');
    assert.equal(await policy('UserSettings', 'User'), 'c');
    assert.equal(await policy('Character', 'User'), 'r');
    assert.equal(await policy('Conversation', 'User'), 'r');
    assert.equal(await policy('Message', 'Conversation'), 'r');
    assert.equal(await policy('MemorySource', 'Message'), 'r');
    assert.equal(await policy('GenerationRequest', 'Message'), 'r');
    assert.equal(await policy('UserSettings', 'Character'), 'r');
    assert.equal(await policy('OutfitItem', 'Outfit'), 'c');
    assert.equal(await policy('EquippedOutfit', 'Outfit'), 'c');
    assert.equal(await policy('SafetyEvent', 'Message'), 'n');
    assert.equal(await policy('Character', 'CharacterTemplate'), 'n');
  });

  it('every CHECK constraint named in the docs or tests exists', async () => {
    const names = (await db.query(`SELECT conname FROM pg_constraint WHERE contype='c' AND connamespace='public'::regnamespace`)).rows.map((r) => r.conname as string);
    const has = (stem: string) => assert.ok(names.some((n) => n.startsWith(stem)), `missing CHECK ${stem}`);
    for (const stem of [
      'generation_reply_iff_completed', 'generation_completed_has_timestamp', 'generation_cancelled_has_timestamp',
      'generation_processing_has_lease', 'generation_processing_has_token', 'generation_fingerprint_not_empty', 'generation_attempts_non_negative',
      'generation_distinct_messages', 'crisis_contact_verified_has_evidence', 'crisis_contact_country_code',
      'outfit_item_slot_fits_category', 'memory_importance_range',
      'memory_confidence_range', 'memory_source_message_needs_conversation',
      'character_profile_limits', 'character_slot_range', 'user_email_normalized', 'user_username_lowercase',
      'user_username_length', 'user_username_no_at', 'user_email_has_at', 'user_reset_attempts_non_negative', 'user_reset_locked_after_5', 'message_not_reply_to_self',
      'user_display_name_length', 'push_device_platform', 'push_device_token_length',
    ]) has(stem);
  });

  it('the ERD documents every GenerationRequest column', async () => {
    const doc = readFileSync(new URL('../docs/database.md', import.meta.url), 'utf8');
    const start = doc.indexOf('  GenerationRequest {');
    const block = doc.slice(start, doc.indexOf('\n  }', start));
    const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name='GenerationRequest' AND table_schema='public'`)).rows.map((r) => r.column_name as string);
    for (const col of cols) {
      if (col === 'createdAt' || col === 'updatedAt') continue; // present on every table, not repeated
      assert.match(block, new RegExp(`\\b${col}\\b`), `ERD block lacks GenerationRequest.${col}`);
    }
  });
});
