// Chat history on a real PostgreSQL (migrations applied): each exchange is
// stored in the character's Conversation as a USER and an ASSISTANT Message,
// read back in order, and only for the owner. Skipped when TEST_DATABASE_URL
// is not set.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import pg from 'pg';

import { DEFAULT_CHARACTER } from '../src/config/default-character.js';
import { createDb, type Db } from '../src/prisma/db.js';
import { PrismaAccountRepository } from '../src/repositories/prisma-account.repository.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);

describe('Chat history on PostgreSQL', { skip }, () => {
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
    const users = `(SELECT id FROM "User" WHERE email LIKE 'hist-${RUN}-%')`;
    const conversations = `(SELECT id FROM "Conversation" WHERE "userId" IN ${users})`;
    for (const sql of [
      `UPDATE "Message" SET "replyToMessageId" = NULL WHERE "conversationId" IN ${conversations}`,
      `DELETE FROM "Message" WHERE "conversationId" IN ${conversations}`,
      `DELETE FROM "Conversation" WHERE "userId" IN ${users}`,
      `UPDATE "UserSettings" SET "activeCharacterId" = NULL WHERE "userId" IN ${users}`,
      `DELETE FROM "CharacterPromptVersion" WHERE "characterId" IN (SELECT id FROM "Character" WHERE "ownerId" IN ${users})`,
      `DELETE FROM "Character" WHERE "ownerId" IN ${users}`,
      `DELETE FROM "User" WHERE email LIKE 'hist-${RUN}-%'`,
    ]) {
      await pool.query(sql);
    }
    await pool.end();
    await db.close();
  });

  const newAccount = async () => {
    const n = ++seq;
    const user = await repo.createAccount({
      username: `hist${RUN}${n}`,
      email: `hist-${RUN}-${n}@example.com`,
      passwordHash: 'scrypt$1$1$1$x$y',
      character: DEFAULT_CHARACTER,
    });
    const character = (await repo.getActiveCharacter(user.id))!;
    return { userId: user.id, characterId: character.id };
  };

  const exchange = (userMessage: string, reply: string, safetyCategories: string[] = []) => ({
    userMessage,
    reply,
    safetyCategories,
  });

  it('stores exchanges in one conversation and reads them back in order, on a new connection', async () => {
    const { userId, characterId } = await newAccount();
    assert.deepEqual(await repo.listChatMessages(userId, characterId, 100), []);

    assert.equal(await repo.appendChatExchange(userId, characterId, exchange('hello', 'Hi!'), new Date()), true);
    assert.equal(await repo.appendChatExchange(userId, characterId, exchange('again', 'Hey!', ['SELF_HARM']), new Date()), true);

    const freshDb = createDb(url!);
    try {
      const messages = await new PrismaAccountRepository(freshDb).listChatMessages(userId, characterId, 100);
      assert.deepEqual(
        messages.map((m) => [m.role, m.content]),
        [
          ['user', 'hello'],
          ['assistant', 'Hi!'],
          ['user', 'again'],
          ['assistant', 'Hey!'],
        ],
      );
    } finally {
      await freshDb.close();
    }

    const rows = await pool.query(
      `SELECT c.id, c."lastMessageAt", count(m.id)::int AS n
         FROM "Conversation" c JOIN "Message" m ON m."conversationId" = c.id
        WHERE c."userId" = $1 GROUP BY c.id`,
      [userId],
    );
    assert.equal(rows.rowCount, 1, 'one conversation');
    assert.equal(rows.rows[0].n, 4);
    assert.ok(rows.rows[0].lastMessageAt);

    const reply = await pool.query(
      `SELECT a."replyToMessageId" = u.id AS linked, u."safetyCategories"
         FROM "Message" a JOIN "Message" u ON u.content = 'again' AND u."conversationId" = a."conversationId"
        WHERE a.content = 'Hey!' AND a."conversationId" = $1`,
      [rows.rows[0].id],
    );
    assert.equal(reply.rows[0].linked, true, 'the reply points at its message');
    assert.deepEqual(reply.rows[0].safetyCategories, ['SELF_HARM']);
  });

  it('returns the latest messages only', async () => {
    const { userId, characterId } = await newAccount();
    for (let i = 1; i <= 3; i++) await repo.appendChatExchange(userId, characterId, exchange(`m${i}`, `r${i}`), new Date());
    const latest = await repo.listChatMessages(userId, characterId, 3);
    assert.deepEqual(latest.map((m) => m.content), ['r2', 'm3', 'r3']);
  });

  it("never reads or writes another user's chat", async () => {
    const a = await newAccount();
    const b = await newAccount();
    await repo.appendChatExchange(a.userId, a.characterId, exchange('private', 'ok'), new Date());
    assert.deepEqual(await repo.listChatMessages(b.userId, a.characterId, 100), []);
    assert.equal(await repo.appendChatExchange(b.userId, a.characterId, exchange('x', 'y'), new Date()), false);
    assert.equal((await repo.listChatMessages(a.userId, a.characterId, 100)).length, 2);
  });
});
