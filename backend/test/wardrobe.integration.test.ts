// The Wardrobe's storage on a real PostgreSQL (migrations applied, including
// 20261222T2045_wardrobe_feature_slots): ClothingItem catalog rows made on
// first use, one equipped Outfit per character, its items replaced on save,
// and ownership on every query. Skipped when TEST_DATABASE_URL is not set.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import pg from 'pg';

import { DEFAULT_CHARACTER } from '../src/config/default-character.js';
import { appearanceToItems, DEFAULT_APPEARANCE, type Appearance } from '../src/config/wardrobe-catalog.js';
import { createDb, type Db } from '../src/prisma/db.js';
import { PrismaAccountRepository } from '../src/repositories/prisma-account.repository.js';
import { ProfileService } from '../src/services/profile.service.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to a migrated scratch database';
const RUN = Math.random().toString(36).slice(2, 8);

const custom: Appearance = {
  frontHair: 'front_hair_4',
  backHair: 'back_hair_2',
  hairColor: 'yellow',
  eyes: 'eyes_2',
  iris: 'green',
  mouth: 'mouth_2',
  top: 'top_02',
  bottom: 'bottom_02',
  accessory: null,
};

describe('Wardrobe on PostgreSQL', { skip }, () => {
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
    // Deleting the characters removes their outfits, items and equipped rows
    // (CASCADE). Catalog rows are shared and stay.
    const users = `(SELECT id FROM "User" WHERE email LIKE 'ward-${RUN}-%')`;
    for (const sql of [
      `UPDATE "UserSettings" SET "activeCharacterId" = NULL WHERE "userId" IN ${users}`,
      `DELETE FROM "CharacterPromptVersion" WHERE "characterId" IN (SELECT id FROM "Character" WHERE "ownerId" IN ${users})`,
      `DELETE FROM "Character" WHERE "ownerId" IN ${users}`,
      `DELETE FROM "User" WHERE email LIKE 'ward-${RUN}-%'`,
    ]) {
      await pool.query(sql);
    }
    await pool.end();
    await db.close();
  });

  const newAccount = async () => {
    const n = ++seq;
    const user = await repo.createAccount({
      username: `ward${RUN}${n}`,
      email: `ward-${RUN}-${n}@example.com`,
      passwordHash: 'scrypt$1$1$1$x$y',
      character: DEFAULT_CHARACTER,
    });
    const character = (await repo.getActiveCharacter(user.id))!;
    return { userId: user.id, characterId: character.id };
  };

  it('saves, replaces and reads back; a new connection sees it (restart)', async () => {
    const { userId, characterId } = await newAccount();
    assert.equal(await repo.getEquippedItems(userId, characterId), null);
    assert.deepEqual(await new ProfileService(repo).getAppearance(userId), DEFAULT_APPEARANCE);

    assert.equal(await repo.saveEquippedItems(userId, characterId, appearanceToItems(DEFAULT_APPEARANCE)), true);
    assert.equal(await repo.saveEquippedItems(userId, characterId, appearanceToItems(custom)), true);

    const freshDb = createDb(url!);
    try {
      const restarted = new ProfileService(new PrismaAccountRepository(freshDb));
      assert.deepEqual(await restarted.getAppearance(userId), custom);
    } finally {
      await freshDb.close();
    }

    const outfits = await pool.query('SELECT id FROM "Outfit" WHERE "characterId" = $1', [characterId]);
    assert.equal(outfits.rowCount, 1, 'one outfit, reused by every save');
    const items = await pool.query(
      'SELECT oi.slot, ci.slug FROM "OutfitItem" oi JOIN "ClothingItem" ci ON ci.id = oi."clothingItemId" WHERE oi."outfitId" = $1 ORDER BY oi.slot',
      [outfits.rows[0].id],
    );
    assert.deepEqual(
      items.rows.map((r) => `${r.slot}=${r.slug}`),
      [
        'BOTTOM=bottom_02',
        'EYES=eyes_2',
        'HAIR_BACK=back_hair_2_yellow',
        'HAIR_FRONT=front_hair_4_yellow',
        'IRIS=iris_green',
        'MOUTH=mouth_2',
        'TOP=top_02',
      ],
      'no accessory row once removed',
    );
    const equipped = await pool.query('SELECT "outfitId" FROM "EquippedOutfit" WHERE "characterId" = $1', [characterId]);
    assert.equal(equipped.rows[0].outfitId, outfits.rows[0].id);
  });

  it('catalog rows are made once and shared', async () => {
    const a = await newAccount();
    const b = await newAccount();
    await repo.saveEquippedItems(a.userId, a.characterId, appearanceToItems(custom));
    await repo.saveEquippedItems(b.userId, b.characterId, appearanceToItems(custom));
    const rows = await pool.query('SELECT count(*)::int AS n FROM "ClothingItem" WHERE slug = $1', ['front_hair_4_yellow']);
    assert.equal(rows.rows[0].n, 1);
  });

  it("another user's character is neither read nor written", async () => {
    const a = await newAccount();
    const b = await newAccount();
    await repo.saveEquippedItems(a.userId, a.characterId, appearanceToItems(custom));
    assert.equal(await repo.getEquippedItems(b.userId, a.characterId), null);
    assert.equal(await repo.saveEquippedItems(b.userId, a.characterId, appearanceToItems(DEFAULT_APPEARANCE)), false);
    assert.deepEqual(await new ProfileService(repo).getAppearance(a.userId), custom);
  });

  it('the database refuses an item in the wrong slot', async () => {
    const { userId, characterId } = await newAccount();
    await repo.saveEquippedItems(userId, characterId, appearanceToItems(custom));
    const outfit = await pool.query('SELECT id FROM "Outfit" WHERE "characterId" = $1', [characterId]);
    const eyes = await pool.query(`SELECT id FROM "ClothingItem" WHERE slug = 'eyes_2'`);
    await assert.rejects(
      pool.query(
        `INSERT INTO "OutfitItem" ("outfitId", "characterId", "clothingItemId", category, slot) VALUES ($1, $2, $3, 'EYES', 'OTHER')`,
        [outfit.rows[0].id, characterId, eyes.rows[0].id],
      ),
      /outfit_item_slot_fits_category/,
    );
  });
});
