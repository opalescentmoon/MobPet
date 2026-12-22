// Wardrobe: the companion's look is stored as catalog ids (never image files),
// validated against what the app's artwork can draw, and only ever read or
// written for the signed-in user's own active character.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { appearanceToItems, DEFAULT_APPEARANCE, itemsToAppearance } from '../src/config/wardrobe-catalog.js';
import { ProfileService } from '../src/services/profile.service.js';
import { accountApp } from './support/account-app.js';

const PATH = '/api/me/character/appearance';

const custom = {
  frontHair: 'front_hair_3',
  backHair: 'back_hair_1',
  hairColor: 'red',
  eyes: 'eyes_2',
  iris: 'green',
  mouth: 'mouth_2',
  top: 'top_02',
  bottom: 'bottom_02',
  accessory: null,
};

const characterOf = (t: ReturnType<typeof accountApp>, userId: string) =>
  [...t.repo.characters.values()].find((c) => c.ownerId === userId)!;

describe('GET/PUT /api/me/character/appearance', () => {
  it('is the default look until something is saved', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const res = await t.call('GET', PATH, undefined, token);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.data, DEFAULT_APPEARANCE);
    assert.equal(res.json.data.accessory, 'halo');
  });

  it('saves the whole look and reads it back', async () => {
    const t = accountApp();
    const { token, userId } = await t.signUp();
    const put = await t.call('PUT', PATH, custom, token);
    assert.equal(put.status, 200);
    assert.deepEqual(put.json.data, custom);
    assert.deepEqual((await t.call('GET', PATH, undefined, token)).json.data, custom);

    // Stored as catalog slugs in outfit slots; no accessory row once removed.
    assert.deepEqual(t.repo.equipped.get(characterOf(t, userId).id), {
      HAIR_FRONT: 'front_hair_3_red',
      HAIR_BACK: 'back_hair_1_red',
      EYES: 'eyes_2',
      IRIS: 'iris_green',
      MOUTH: 'mouth_2',
      TOP: 'top_02',
      BOTTOM: 'bottom_02',
    });
  });

  it('survives a restart: a fresh service over the same storage reads it', async () => {
    const t = accountApp();
    const { token, userId } = await t.signUp();
    await t.call('PUT', PATH, custom, token);
    const restarted = new ProfileService(t.repo);
    assert.deepEqual(await restarted.getAppearance(userId), custom);
  });

  it('writes nothing when the look is unchanged', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    await t.call('PUT', PATH, custom, token);
    assert.equal(t.repo.saveCount, 1);
    const again = await t.call('PUT', PATH, custom, token);
    assert.equal(again.status, 200);
    assert.deepEqual(again.json.data, custom);
    assert.equal(t.repo.saveCount, 1);
    await t.call('PUT', PATH, { ...custom, mouth: 'mouth_1' }, token);
    assert.equal(t.repo.saveCount, 2);
  });

  it('accepts every front/back hair mix in every colour', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    for (const n of [1, 2, 3, 4]) {
      for (const m of [1, 2, 3, 4]) {
        for (const hairColor of ['grey', 'brown', 'red', 'yellow']) {
          const body = { ...DEFAULT_APPEARANCE, frontHair: `front_hair_${n}`, backHair: `back_hair_${m}`, hairColor, iris: 'yellow' };
          const res = await t.call('PUT', PATH, body, token);
          assert.equal(res.status, 200, JSON.stringify(body));
          assert.deepEqual(res.json.data, body);
        }
      }
    }
  });

  it('front and back hair change independently', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    await t.call('PUT', PATH, { ...custom, frontHair: 'front_hair_2', backHair: 'back_hair_4' }, token);
    const res = await t.call('PUT', PATH, { ...custom, frontHair: 'front_hair_2', backHair: 'back_hair_3' }, token);
    assert.equal(res.json.data.frontHair, 'front_hair_2', 'front kept');
    assert.equal(res.json.data.backHair, 'back_hair_3');
  });

  it('refuses unknown ids, file paths, missing and extra fields', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const bad: Record<string, unknown>[] = [
      { ...custom, frontHair: 'front_hair_5' },
      { ...custom, backHair: 'back_hair_0' },
      { ...custom, frontHair: 'back_hair_2' },
      { ...custom, backHair: 'front_hair_2' },
      { ...custom, hairStyle: 'hair_1' },
      { ...custom, hairColor: 'blue' },
      { ...custom, eyes: 'eyes_3' },
      { ...custom, iris: 'violet' },
      { ...custom, mouth: 'mouth_9' },
      { ...custom, top: 'top_03' },
      { ...custom, bottom: '../../etc/passwd' },
      { ...custom, top: 'assets/characters/outfit/tops/top_01/asset_sprite_layer_body_outfit.png' },
      { ...custom, accessory: 'crown' },
      { ...custom, accessory: undefined },
      { ...custom, characterId: 'someone-elses' },
      { ...custom, ownerId: 'someone-else' },
      {},
    ];
    for (const body of bad) {
      const res = await t.call('PUT', PATH, body, token);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.json.error.code, 'INVALID_REQUEST');
    }
    assert.equal(t.repo.saveCount, 0);
    assert.equal(t.repo.catalog.size, 0, 'nothing reached the catalog');
  });

  it('needs a session', async () => {
    const t = accountApp();
    assert.equal((await t.call('GET', PATH)).status, 401);
    assert.equal((await t.call('PUT', PATH, custom)).status, 401);
    assert.equal((await t.call('PUT', PATH, custom, 'not-a-token')).status, 401);
  });

  it("each user reads and writes only their own companion's look", async () => {
    const t = accountApp();
    const a = await t.signUp();
    const b = await t.signUp();
    await t.call('PUT', PATH, custom, a.token);

    assert.deepEqual((await t.call('GET', PATH, undefined, b.token)).json.data, DEFAULT_APPEARANCE);
    await t.call('PUT', PATH, { ...DEFAULT_APPEARANCE, top: 'top_02' }, b.token);
    assert.deepEqual((await t.call('GET', PATH, undefined, a.token)).json.data, custom, "b's save left a's look alone");
    assert.equal(t.repo.equipped.get(characterOf(t, a.userId).id)?.TOP, 'top_02');
    assert.equal(t.repo.equipped.get(characterOf(t, b.userId).id)?.TOP, 'top_02');
    assert.equal(t.repo.equipped.get(characterOf(t, a.userId).id)?.HAIR_FRONT, 'front_hair_3_red');
  });

  it("the repository refuses another user's character even when asked directly", async () => {
    const t = accountApp();
    const a = await t.signUp();
    const b = await t.signUp();
    const aCharacter = characterOf(t, a.userId).id;
    assert.equal(await t.repo.saveEquippedItems(b.userId, aCharacter, appearanceToItems(DEFAULT_APPEARANCE)), false);
    assert.equal(await t.repo.getEquippedItems(b.userId, aCharacter), null);
    assert.equal(t.repo.equipped.has(aCharacter), false);
  });
});

describe('wardrobe catalog', () => {
  it('front and back hair are separate items in the one hair colour', () => {
    const items = appearanceToItems({ ...DEFAULT_APPEARANCE, frontHair: 'front_hair_2', backHair: 'back_hair_4', hairColor: 'brown' });
    assert.deepEqual(
      items.filter((i) => i.category.startsWith('HAIR')).map((i) => [i.slug, i.slot]),
      [
        ['front_hair_2_brown', 'HAIR_FRONT'],
        ['back_hair_4_brown', 'HAIR_BACK'],
      ],
    );
  });

  it('every category sits in its own slot; the accessory in ACCESSORY_1', () => {
    for (const i of appearanceToItems(DEFAULT_APPEARANCE)) {
      assert.equal(i.slot, i.category === 'ACCESSORY' ? 'ACCESSORY_1' : i.category, i.slug);
    }
  });

  it('reads back what it writes', () => {
    for (const look of [DEFAULT_APPEARANCE, custom as typeof DEFAULT_APPEARANCE]) {
      const slots = Object.fromEntries(appearanceToItems(look).map((i) => [i.slot, i.slug]));
      assert.deepEqual(itemsToAppearance(slots), look);
    }
  });

  it('a slot holding something the catalog no longer has falls back to the default', () => {
    assert.deepEqual(
      itemsToAppearance({ HAIR_FRONT: 'front_hair_9_red', HAIR_BACK: 'back_hair_2_red', TOP: 'top_07', IRIS: 'iris_pink', ACCESSORY_1: 'crown' }),
      { ...DEFAULT_APPEARANCE, backHair: 'back_hair_2', hairColor: 'red', accessory: null },
    );
  });
});
