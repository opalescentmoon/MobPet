// Audit: CHECK constraints that no other test asserts by name. Each test breaks
// exactly one rule and expects that constraint. Needs TEST_DATABASE_URL (migrated
// scratch database); each test is rolled back.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);
const CHECK = '23514';

describe('remaining CHECK constraints (audit)', { skip }, () => {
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
    one(`INSERT INTO "User"("username","email","passwordHash") VALUES ($1,$2,'h') RETURNING id`, [`chk${++n}${RUN}`, `chk${n}-${RUN}@example.com`]);
  const character = (u: string) => one(`INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,'c',1) RETURNING id`, [u]);

  async function breaks(constraint: string, sql: string, params: unknown[] = []) {
    await db.query('SAVEPOINT s');
    try {
      await db.query(sql, params);
      assert.fail(`expected ${constraint} to reject the statement`);
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      const e = error as pg.DatabaseError;
      assert.equal(e.code, CHECK, e.message);
      assert.match(e.constraint ?? '', new RegExp(constraint));
    } finally {
      await db.query('ROLLBACK TO s');
    }
  }

  it('character_name_not_blank, character_template_name_not_blank, outfit_name_not_blank', async () => {
    const u = await user();
    await breaks('character_name_not_blank', `INSERT INTO "Character"("ownerId","name","slot") VALUES ($1,'   ',1)`, [u]);
    await breaks('character_template_name_not_blank', `INSERT INTO "CharacterTemplate"("slug","name","category") VALUES ('t','  ','pet')`);
    const c = await character(u);
    await breaks('outfit_name_not_blank', `INSERT INTO "Outfit"("characterId","name") VALUES ($1,' ')`, [c]);
  });

  it('memory_content_not_blank, memory_source_message_type, memory_source_conversation_type', async () => {
    const u = await user();
    const c = await character(u);
    await breaks('memory_content_not_blank', `INSERT INTO "CharacterMemory"("characterId","userId","category","content") VALUES ($1,$2,'OTHER','  ')`, [c, u]);
    const mem = await one(`INSERT INTO "CharacterMemory"("characterId","userId","category","content") VALUES ($1,$2,'OTHER','x') RETURNING id`, [c, u]);
    await breaks('memory_source_message_type', `INSERT INTO "MemorySource"("memoryId","characterId","sourceType") VALUES ($1,$2,'MESSAGE')`, [mem, c]);
    await breaks('memory_source_conversation_type', `INSERT INTO "MemorySource"("memoryId","characterId","sourceType") VALUES ($1,$2,'SUMMARY')`, [mem, c]);
    // a manual memory needs no message or conversation
    await db.query(`INSERT INTO "MemorySource"("memoryId","characterId","sourceType") VALUES ($1,$2,'MANUAL')`, [mem, c]);
  });

  it('media_asset_dimensions: size >= 0, width and height > 0', async () => {
    const ins = (size: number, w: number | null, h: number | null) =>
      db.query(
        `INSERT INTO "MediaAsset"("storageProvider","storageKey","mimeType","fileSize","width","height","assetCategory") VALUES ('LOCAL',$1,'image/png',$2,$3,$4,'OTHER')`,
        [`dim-${++n}-${RUN}`, size, w, h],
      );
    await ins(0, 1, 1);
    await ins(10, null, null);
    for (const [size, w, h] of [[-1, 1, 1], [1, 0, 1], [1, 1, 0], [1, -5, 1]] as const) {
      await db.query('SAVEPOINT s');
      await assert.rejects(ins(size, w, h), (e: pg.DatabaseError) => e.code === CHECK && /media_asset_dimensions/.test(e.constraint ?? ''));
      await db.query('ROLLBACK TO s');
    }
  });

  it('prompt_version_positive', async () => {
    const c = await character(await user());
    await breaks('prompt_version_positive', `INSERT INTO "CharacterPromptVersion"("characterId","version","bioSnapshot","personalitySnapshot") VALUES ($1,0,'b','p')`, [c]);
  });

  // Six array columns forbid NULL elements. PostgreSQL cuts constraint names at
  // 63 characters, so the stem "elem_not_nul" is matched together with the column.
  it('no array column accepts a NULL element: styleRules (x3), safetyCategories, categories, actionsTaken', async () => {
    const u = await user();
    const c = await character(u);
    const conv = await one(`INSERT INTO "Conversation"("userId","characterId") VALUES ($1,$2) RETURNING id`, [u, c]);
    await breaks('Character_styleRules_elem_not_nul', `INSERT INTO "Character"("ownerId","name","slot","styleRules") VALUES ($1,'n',2,ARRAY['a',NULL])`, [u]);
    await breaks('CharacterTemplate_defaultStyleRules_elem_not_nul', `INSERT INTO "CharacterTemplate"("slug","name","category","defaultStyleRules") VALUES ('t-${RUN}','n','pet',ARRAY['a',NULL])`);
    await breaks('CharacterPromptVersion_styleRulesSnapshot_elem_not_nul', `INSERT INTO "CharacterPromptVersion"("characterId","version","bioSnapshot","personalitySnapshot","styleRulesSnapshot") VALUES ($1,1,'b','p',ARRAY['a',NULL])`, [c]);
    await breaks('Message_safetyCategories_elem_not_nul', `INSERT INTO "Message"("conversationId","role","content","safetyCategories") VALUES ($1,'USER','x',ARRAY['a',NULL])`, [conv]);
    await breaks('SafetyEvent_categories_elem_not_nul', `INSERT INTO "SafetyEvent"("categories","actionsTaken") VALUES (ARRAY['a',NULL],'{}')`);
    await breaks('SafetyEvent_actionsTaken_elem_not_nul', `INSERT INTO "SafetyEvent"("categories","actionsTaken") VALUES ('{}',ARRAY['CRISIS_RESOURCES_SHOWN',NULL])`);
  });

  it('session_expires_after_created', async () => {
    const u = await user();
    await breaks('session_expires_after_created', `INSERT INTO "Session"("userId","tokenHash","expiresAt") VALUES ($1,'th-${RUN}', now() - interval '1 day')`, [u]);
    await db.query(`INSERT INTO "Session"("userId","tokenHash","expiresAt") VALUES ($1,'th2-${RUN}', now() + interval '1 day')`, [u]);
  });
});
