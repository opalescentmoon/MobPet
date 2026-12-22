// PrismaAccountRepository against a real PostgreSQL (the migrations applied,
// including 20261221T0941_profile_settings_push). Checks the queries and the
// database rules the unit tests can only imitate. Fixtures are committed and
// removed in `after`. Skipped when TEST_DATABASE_URL is not set.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import pg from 'pg';

import { DEFAULT_CHARACTER } from '../src/config/default-character.js';
import { createDb, type Db } from '../src/prisma/db.js';
import { UniqueViolationError } from '../src/repositories/account.repository.js';
import { PrismaAccountRepository } from '../src/repositories/prisma-account.repository.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);

describe('PrismaAccountRepository', { skip }, () => {
  let pool: pg.Pool;
  let db: Db;
  let repo: PrismaAccountRepository;
  let seq = 0;

  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 4 });
    db = createDb(url!);
    repo = new PrismaAccountRepository(db);
  });

  after(async () => {
    const users = `(SELECT id FROM "User" WHERE email LIKE 'acct-${RUN}-%')`;
    for (const sql of [
      `UPDATE "UserSettings" SET "activeCharacterId" = NULL WHERE "userId" IN ${users}`,
      `DELETE FROM "CharacterPromptVersion" WHERE "characterId" IN (SELECT id FROM "Character" WHERE "ownerId" IN ${users})`,
      `DELETE FROM "Character" WHERE "ownerId" IN ${users}`,
      `DELETE FROM "User" WHERE email LIKE 'acct-${RUN}-%'`,
    ]) {
      await pool.query(sql);
    }
    await pool.end();
    await db.close();
  });

  const newAccount = () => {
    const n = ++seq;
    return repo.createAccount({
      username: `acct${RUN}${n}`,
      email: `acct-${RUN}-${n}@example.com`,
      passwordHash: 'scrypt$1$1$1$x$y',
      character: DEFAULT_CHARACTER,
    });
  };

  it('createAccount makes the user, settings and an active slot-1 character with version 1', async () => {
    const user = await newAccount();
    const settings = await repo.getSettings(user.id);
    const character = await repo.getActiveCharacter(user.id);
    assert.equal(settings?.activeCharacterId, character?.id);
    assert.equal(settings?.notificationEnabled, true);
    assert.equal(settings?.theme, 'SYSTEM');
    assert.equal(character?.name, 'Mochi');
    const versions = await pool.query('SELECT version FROM "CharacterPromptVersion" WHERE "characterId" = $1', [character!.id]);
    assert.deepEqual(versions.rows.map((r) => r.version), [1]);
  });

  it('maps unique violations on username and email', async () => {
    const user = await newAccount();
    await assert.rejects(
      repo.createAccount({ username: user.username, email: `acct-${RUN}-dup@example.com`, passwordHash: 'h', character: DEFAULT_CHARACTER }),
      (e) => e instanceof UniqueViolationError && e.field === 'username',
    );
    const other = await newAccount();
    await assert.rejects(repo.updateEmail(other.id, user.email), (e) => e instanceof UniqueViolationError && e.field === 'email');
  });

  it('updateCharacter is owner-scoped and snapshots instruction changes', async () => {
    const a = await newAccount();
    const b = await newAccount();
    const aChar = (await repo.getActiveCharacter(a.id))!;
    assert.equal(await repo.updateCharacter(b.id, aChar.id, { name: 'Stolen' }), null);
    const updated = await repo.updateCharacter(a.id, aChar.id, { name: 'Pudding', gender: 'Female', personality: 'Shy.' });
    assert.equal(updated?.name, 'Pudding');
    assert.equal((await repo.getActiveCharacter(a.id))?.personality, 'Shy.');
    const versions = await pool.query('SELECT version, "personalitySnapshot" p FROM "CharacterPromptVersion" WHERE "characterId" = $1 ORDER BY version', [aChar.id]);
    assert.deepEqual(versions.rows.map((r) => [r.version, r.p]), [[1, DEFAULT_CHARACTER.personality], [2, 'Shy.']]);
  });

  it('getActiveCharacter follows the selection, and skips archived or deleted characters', async () => {
    const user = await newAccount();
    const mochi = (await repo.getActiveCharacter(user.id))!;
    const insert = async (slot: number, name: string) =>
      (await pool.query('INSERT INTO "Character" ("ownerId", name, slot) VALUES ($1, $2, $3) RETURNING id', [user.id, name, slot]))
        .rows[0].id as string;
    const luna = await insert(2, 'Luna');
    const select = (id: string) =>
      pool.query('UPDATE "UserSettings" SET "activeCharacterId" = $1 WHERE "userId" = $2', [id, user.id]);

    await select(luna);
    assert.equal((await repo.getActiveCharacter(user.id))?.name, 'Luna');

    await pool.query('UPDATE "Character" SET "isArchived" = true WHERE id = $1', [luna]);
    assert.equal((await repo.getActiveCharacter(user.id))?.id, mochi.id, 'archived selection falls back to slot 1');

    const pudding = await insert(3, 'Pudding');
    await select(pudding);
    await pool.query('UPDATE "Character" SET "deletedAt" = now() WHERE id = $1', [pudding]);
    assert.equal((await repo.getActiveCharacter(user.id))?.id, mochi.id, 'deleted selection falls back to slot 1');
  });

  it('the database itself refuses bio > 800 and personality > 500', async () => {
    const user = await newAccount();
    const c = (await repo.getActiveCharacter(user.id))!;
    await assert.rejects(pool.query('UPDATE "Character" SET bio = $1 WHERE id = $2', ['b'.repeat(801), c.id]), /character_profile_limits/);
    await assert.rejects(pool.query('UPDATE "Character" SET personality = $1 WHERE id = $2', ['p'.repeat(501), c.id]), /character_profile_limits/);
    await pool.query('UPDATE "Character" SET bio = $1, personality = $2 WHERE id = $3', ['b'.repeat(800), 'p'.repeat(500), c.id]);
  });

  it('stores the birthday as a date only and the nickname within 60 characters', async () => {
    const user = await newAccount();
    await repo.updateProfileSettings(user.id, { displayName: 'Bun', birthday: '2004-02-29', theme: 'DARK', notificationEnabled: false });
    const stored = await repo.findUserById(user.id);
    assert.equal(stored?.birthday, '2004-02-29');
    assert.equal(stored?.displayName, 'Bun');
    const type = await pool.query(`SELECT data_type FROM information_schema.columns WHERE table_name = 'User' AND column_name = 'birthday'`);
    assert.equal(type.rows[0].data_type, 'date');
    assert.equal((await repo.getSettings(user.id))?.theme, 'DARK');
    await assert.rejects(pool.query('UPDATE "User" SET "displayName" = $1 WHERE id = $2', ['n'.repeat(61), user.id]), /user_display_name_length/);
  });

  it('sessions: create, find, revoke one, revoke all with device carry-over', async () => {
    const user = await newAccount();
    const expiresAt = new Date(Date.now() + 60_000);
    const s1 = await repo.createSession({ userId: user.id, tokenHash: `h1-${RUN}-${user.id}`, expiresAt });
    const s2 = await repo.createSession({ userId: user.id, tokenHash: `h2-${RUN}-${user.id}`, expiresAt });
    await repo.upsertPushDevice({ userId: user.id, sessionId: s1.id, token: `t1-${RUN}-${user.id}`, platform: 'android' });
    await repo.upsertPushDevice({ userId: user.id, sessionId: s2.id, token: `t2-${RUN}-${user.id}`, platform: 'android' });

    const s3 = await repo.createSession({ userId: user.id, tokenHash: `h3-${RUN}-${user.id}`, expiresAt });
    await repo.revokeAllSessions(user.id, new Date(), { keepPushDevicesOf: s1.id, moveDevicesTo: s3.id });
    assert.ok((await repo.findSessionByTokenHash(`h1-${RUN}-${user.id}`))?.session.revokedAt);
    assert.ok((await repo.findSessionByTokenHash(`h2-${RUN}-${user.id}`))?.session.revokedAt);
    assert.equal((await repo.findSessionByTokenHash(`h3-${RUN}-${user.id}`))?.session.revokedAt, null);
    assert.deepEqual(await repo.listPushTokens(user.id), [`t1-${RUN}-${user.id}`]);
    const moved = await pool.query('SELECT "sessionId" FROM "PushDevice" WHERE token = $1', [`t1-${RUN}-${user.id}`]);
    assert.equal(moved.rows[0].sessionId, s3.id);

    await repo.revokeSession(s3.id, new Date());
    assert.deepEqual(await repo.listPushTokens(user.id), []);
  });

  it('a push token moves to the newest account that registers it', async () => {
    const a = await newAccount();
    const b = await newAccount();
    const expiresAt = new Date(Date.now() + 60_000);
    const sa = await repo.createSession({ userId: a.id, tokenHash: `ha-${RUN}-${a.id}`, expiresAt });
    const sb = await repo.createSession({ userId: b.id, tokenHash: `hb-${RUN}-${b.id}`, expiresAt });
    const token = `shared-${RUN}-${a.id}`;
    await repo.upsertPushDevice({ userId: a.id, sessionId: sa.id, token, platform: 'android' });
    await repo.upsertPushDevice({ userId: b.id, sessionId: sb.id, token, platform: 'android' });
    assert.deepEqual(await repo.listPushTokens(a.id), []);
    assert.deepEqual(await repo.listPushTokens(b.id), [token]);
    await repo.removePushDevice(a.id, token);
    assert.deepEqual(await repo.listPushTokens(b.id), [token], 'a cannot remove b\'s token');
  });

  it('inactivity: candidates, compare-and-set claim, release, and reset by activity', async () => {
    const user = await newAccount();
    const quietSince = new Date(Date.now() - 80 * 3600_000);
    await repo.recordChatActivity(user.id, quietSince);
    const cutoff = new Date(Date.now() - 72 * 3600_000);
    const found = (await repo.findInactiveCandidates(cutoff, 1000)).find((c) => c.userId === user.id);
    assert.equal(found?.lastChatActivityAt.getTime(), quietSince.getTime());

    const claimedAt = new Date();
    assert.equal(await repo.claimInactivityNotification(user.id, quietSince, claimedAt), true);
    assert.equal(await repo.claimInactivityNotification(user.id, quietSince, new Date()), false, 'claimed once');
    assert.ok(!(await repo.findInactiveCandidates(cutoff, 1000)).some((c) => c.userId === user.id));

    await repo.releaseInactivityClaim(user.id, claimedAt);
    assert.ok((await repo.findInactiveCandidates(cutoff, 1000)).some((c) => c.userId === user.id));

    await repo.recordChatActivity(user.id, new Date());
    assert.equal(await repo.claimInactivityNotification(user.id, quietSince, new Date()), false, 'user came back');

    await repo.recordChatActivity(user.id, quietSince);
    await repo.updateProfileSettings(user.id, { notificationEnabled: false });
    assert.equal(await repo.claimInactivityNotification(user.id, quietSince, new Date()), false, 'notifications off');
  });

  it('softDeleteUser hides the user, revokes sessions, removes devices, keeps the character', async () => {
    const user = await newAccount();
    const s = await repo.createSession({ userId: user.id, tokenHash: `hd-${RUN}-${user.id}`, expiresAt: new Date(Date.now() + 60_000) });
    await repo.upsertPushDevice({ userId: user.id, sessionId: s.id, token: `td-${RUN}-${user.id}`, platform: 'android' });
    await repo.softDeleteUser(user.id, new Date());
    assert.equal(await repo.findUserById(user.id), null);
    assert.equal(await repo.findUserByLogin(user.username), null);
    assert.ok((await repo.findSessionByTokenHash(`hd-${RUN}-${user.id}`))?.session.revokedAt);
    assert.deepEqual(await repo.listPushTokens(user.id), []);
    assert.equal((await repo.getSettings(user.id))?.notificationEnabled, false);
    const kept = await pool.query('SELECT count(*)::int n FROM "Character" WHERE "ownerId" = $1', [user.id]);
    assert.equal(kept.rows[0].n, 1);
  });
});
