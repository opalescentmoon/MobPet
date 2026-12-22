// The Wardrobe's options: every look the app's bundled chibi artwork can draw
// (mobile/assets/characters, composed by mobile/lib/models/chibi.dart).
//
// The images never reach the backend. The API accepts only the ids below,
// and the database stores each choice as a ClothingItem catalog row (by slug)
// worn in an OutfitItem slot of the character's equipped Outfit.
//
// Adding an option: add the artwork to the app, add its id here (and to
// ChibiLook in the app). Catalog rows are created on first use, so there is
// nothing to seed.

export const FRONT_HAIRS = ['front_hair_1', 'front_hair_2', 'front_hair_3', 'front_hair_4'] as const;
export const BACK_HAIRS = ['back_hair_1', 'back_hair_2', 'back_hair_3', 'back_hair_4'] as const;
export const HAIR_COLORS = ['grey', 'brown', 'red', 'yellow'] as const;
export const EYE_SHAPES = ['eyes_1', 'eyes_2'] as const;
export const IRIS_COLORS = ['blue', 'green', 'yellow'] as const;
export const MOUTHS = ['mouth_1', 'mouth_2'] as const;
export const TOPS = ['top_01', 'top_02'] as const;
export const BOTTOMS = ['bottom_01', 'bottom_02'] as const;
export const ACCESSORIES = ['halo'] as const;

export type ClothingCategory = 'TOP' | 'BOTTOM' | 'ACCESSORY' | 'HAIR_FRONT' | 'HAIR_BACK' | 'EYES' | 'IRIS' | 'MOUTH';
export type OutfitSlot = 'TOP' | 'BOTTOM' | 'HAIR_FRONT' | 'HAIR_BACK' | 'EYES' | 'IRIS' | 'MOUTH' | 'ACCESSORY_1';

export interface Appearance {
  frontHair: (typeof FRONT_HAIRS)[number];
  backHair: (typeof BACK_HAIRS)[number];
  /** Colours both hair layers. */
  hairColor: (typeof HAIR_COLORS)[number];
  eyes: (typeof EYE_SHAPES)[number];
  iris: (typeof IRIS_COLORS)[number];
  mouth: (typeof MOUTHS)[number];
  top: (typeof TOPS)[number];
  bottom: (typeof BOTTOMS)[number];
  /** null: none worn. */
  accessory: (typeof ACCESSORIES)[number] | null;
}

/** What a companion looks like before anything is saved. */
export const DEFAULT_APPEARANCE: Appearance = {
  frontHair: 'front_hair_1',
  backHair: 'back_hair_1',
  hairColor: 'grey',
  eyes: 'eyes_1',
  iris: 'blue',
  mouth: 'mouth_1',
  top: 'top_01',
  bottom: 'bottom_01',
  accessory: 'halo',
};

/** One catalog row and the slot it is worn in. */
export interface WornItem {
  slug: string;
  name: string;
  category: ClothingCategory;
  slot: OutfitSlot;
}

const title = (id: string) => id.replace(/_0?/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * The catalog rows an appearance is made of. Front and back hair are separate
 * items, each in the one hair colour (`front_hair_2_red`, `back_hair_4_red`).
 */
export function appearanceToItems(a: Appearance): WornItem[] {
  const items: WornItem[] = [
    {
      slug: `${a.frontHair}_${a.hairColor}`,
      name: `${title(a.frontHair)} (${a.hairColor})`,
      category: 'HAIR_FRONT',
      slot: 'HAIR_FRONT',
    },
    {
      slug: `${a.backHair}_${a.hairColor}`,
      name: `${title(a.backHair)} (${a.hairColor})`,
      category: 'HAIR_BACK',
      slot: 'HAIR_BACK',
    },
    { slug: a.eyes, name: title(a.eyes), category: 'EYES', slot: 'EYES' },
    { slug: `iris_${a.iris}`, name: `${title(a.iris)} eyes`, category: 'IRIS', slot: 'IRIS' },
    { slug: a.mouth, name: title(a.mouth), category: 'MOUTH', slot: 'MOUTH' },
    { slug: a.top, name: title(a.top), category: 'TOP', slot: 'TOP' },
    { slug: a.bottom, name: title(a.bottom), category: 'BOTTOM', slot: 'BOTTOM' },
  ];
  if (a.accessory) items.push({ slug: a.accessory, name: title(a.accessory), category: 'ACCESSORY', slot: 'ACCESSORY_1' });
  return items;
}

const includes = <T extends string>(list: readonly T[], value: string | undefined): value is T =>
  value !== undefined && (list as readonly string[]).includes(value);

/**
 * Reads back what an equipped outfit wears (slugs per slot). A slot that is
 * empty or holds something this catalog no longer has falls back to the
 * default; an empty accessory slot means none worn. The hair colour is the
 * front hair's (both layers are always saved in the same one).
 */
export function itemsToAppearance(slugs: Partial<Record<OutfitSlot, string>>): Appearance {
  const d = DEFAULT_APPEARANCE;
  const front = /^(front_hair_\d+)_([a-z]+)$/.exec(slugs.HAIR_FRONT ?? '');
  const back = /^(back_hair_\d+)_([a-z]+)$/.exec(slugs.HAIR_BACK ?? '');
  const iris = /^iris_([a-z]+)$/.exec(slugs.IRIS ?? '')?.[1];
  const hairColor = [front?.[2], back?.[2]].find((c) => includes(HAIR_COLORS, c));
  return {
    frontHair: includes(FRONT_HAIRS, front?.[1]) ? front[1] : d.frontHair,
    backHair: includes(BACK_HAIRS, back?.[1]) ? back[1] : d.backHair,
    hairColor: includes(HAIR_COLORS, hairColor) ? hairColor : d.hairColor,
    eyes: includes(EYE_SHAPES, slugs.EYES) ? slugs.EYES : d.eyes,
    iris: includes(IRIS_COLORS, iris) ? iris : d.iris,
    mouth: includes(MOUTHS, slugs.MOUTH) ? slugs.MOUTH : d.mouth,
    top: includes(TOPS, slugs.TOP) ? slugs.TOP : d.top,
    bottom: includes(BOTTOMS, slugs.BOTTOM) ? slugs.BOTTOM : d.bottom,
    accessory: includes(ACCESSORIES, slugs.ACCESSORY_1) ? slugs.ACCESSORY_1 : null,
  };
}
