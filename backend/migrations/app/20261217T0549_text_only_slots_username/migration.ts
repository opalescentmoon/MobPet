#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/36be2973c60aa84517c54bdf65fdfb26e9c64bdad1a8b7a4b10ef781f74fb570/contract';
import endContract from '../../snapshots/36be2973c60aa84517c54bdf65fdfb26e9c64bdad1a8b7a4b10ef781f74fb570/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/e1867faa526d4bdee7a809f8f97fe0bad3fc30889777b1643c0a8655536a1a90/contract';
import startContract from '../../snapshots/e1867faa526d4bdee7a809f8f97fe0bad3fc30889777b1643c0a8655536a1a90/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_characterId_clothingItemId_fkey',
        kind: 'foreignKey',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'CharacterMemory',
        constraint: 'CharacterMemory_category_check_2a06f787',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_category_check_1be197ba',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_rarity_check_e43fc6e6',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'clothing_price_non_negative_853b38e8',
      }),
      this.dropColumn({ schema: 'public', table: 'ClothingItem', column: 'description' }),
      this.dropColumn({ schema: 'public', table: 'ClothingItem', column: 'price' }),
      this.dropColumn({ schema: 'public', table: 'ClothingItem', column: 'rarity' }),
      this.dropIndex({
        schema: 'public',
        table: 'ClothingItem',
        index: 'ClothingItem_category_isAvailable_idx_df92d2c4',
      }),
      this.dropColumn({ schema: 'public', table: 'ClothingItem', column: 'isAvailable' }),
      this.dropTable({ schema: 'public', table: 'EmailVerificationToken' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'MediaAsset',
        constraint: 'MediaAsset_assetCategory_check_dfc9ee29',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Message',
        constraint: 'Message_contentType_check_1d0cf640',
      }),
      this.dropColumn({ schema: 'public', table: 'Message', column: 'contentType' }),
      this.dropTable({ schema: 'public', table: 'MessageAttachment' }),
      this.dropTable({ schema: 'public', table: 'OAuthAccount' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_category_check_1be197ba',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_slot_check_74d446e3',
      }),
      this.dropTable({ schema: 'public', table: 'CharacterWardrobeItem' }),
      this.dropIndex({
        schema: 'public',
        table: 'OutfitItem',
        index: 'OutfitItem_characterId_clothingItemId_idx_b9100736',
      }),
      this.dropTable({ schema: 'public', table: 'RelationshipEvent' }),
      this.dropTable({ schema: 'public', table: 'RelationshipMilestone' }),
      this.dropTable({ schema: 'public', table: 'RelationshipProfile' }),
      this.dropColumn({ schema: 'public', table: 'User', column: 'emailVerifiedAt' }),
      this.dropTable({ schema: 'public', table: 'UserInventoryItem' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'UserSettings',
        constraint: 'user_settings_language_not_empty_d05b2fb6',
      }),
      this.dropColumn({ schema: 'public', table: 'UserSettings', column: 'language' }),
      this.addColumn({
        schema: 'public',
        table: 'UserSettings',
        column: col('activeCharacterId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'UserSettings',
        column: col('overlayEnabled', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'User', column: 'passwordHash' }),
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'Character',
        column: 'slot',
        type: 'int4',
        temporaryDefault: sql`0`,
      }),
      this.addRequiredColumnToEmptyTable({
        schema: 'public',
        table: 'User',
        column: 'username',
        type: 'text',
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'ClothingItem',
        column: 'category',
        value: 'DRESS',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'ClothingCategory', member: 'DRESS' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'OutfitItem',
        column: 'category',
        value: 'DRESS',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'ClothingCategory', member: 'DRESS' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'ClothingItem',
        column: 'category',
        value: 'OUTERWEAR',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'ClothingCategory', member: 'OUTERWEAR' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'OutfitItem',
        column: 'category',
        value: 'OUTERWEAR',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'ClothingCategory', member: 'OUTERWEAR' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'ClothingItem',
        column: 'category',
        value: 'SHOES',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'ClothingCategory', member: 'SHOES' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'OutfitItem',
        column: 'category',
        value: 'SHOES',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'ClothingCategory', member: 'SHOES' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'MediaAsset',
        column: 'assetCategory',
        value: 'MESSAGE_ATTACHMENT',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'MediaCategory', member: 'MESSAGE_ATTACHMENT' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'CharacterMemory',
        column: 'category',
        value: 'RELATIONSHIP',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'MemoryCategory', member: 'RELATIONSHIP' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'OutfitItem',
        column: 'slot',
        value: 'DRESS',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'OutfitSlot', member: 'DRESS' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'OutfitItem',
        column: 'slot',
        value: 'OUTERWEAR',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'OutfitSlot', member: 'OUTERWEAR' },
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'OutfitItem',
        column: 'slot',
        value: 'SHOES',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { namespaceId: 'public', enum: 'OutfitSlot', member: 'SHOES' },
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Character',
        constraint: 'character_slot_range_84a80690',
        expression: sql`"slot" BETWEEN 1 AND 3`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'CharacterMemory',
        constraint: 'CharacterMemory_category_check_fb5d1a05',
        expression: sql`"category" IN ('USER_PREFERENCE', 'PERSONAL_INFORMATION', 'IMPORTANT_EVENT', 'SHARED_EXPERIENCE', 'INTEREST', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_category_check_aa954bdc',
        expression: sql`"category" IN ('TOP', 'BOTTOM', 'ACCESSORY', 'HAIRSTYLE', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'MediaAsset',
        constraint: 'MediaAsset_assetCategory_check_0ae28705',
        expression: sql`"assetCategory" IN ('USER_AVATAR', 'CHARACTER_AVATAR', 'CHARACTER_EXPRESSION', 'CHARACTER_REFERENCE', 'WARDROBE_ITEM', 'OUTFIT_THUMBNAIL', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_category_check_aa954bdc',
        expression: sql`"category" IN ('TOP', 'BOTTOM', 'ACCESSORY', 'HAIRSTYLE', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_slot_check_441b4b2b',
        expression: sql`"slot" IN ('TOP', 'BOTTOM', 'HAIRSTYLE', 'ACCESSORY_1', 'ACCESSORY_2', 'ACCESSORY_3', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_username_length_bf739d46',
        expression: sql`length("username") BETWEEN 3 AND 30`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_username_lowercase_86393999',
        expression: sql`"username" = lower("username")`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_username_no_at_c791908b',
        expression: sql`position('@' in "username") = 0`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'User',
        constraint: 'User_username_key',
        columns: ['username'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Character',
        index: 'character_owner_slot_unique_835ce8ec',
        columns: ['ownerId', 'slot'],
        extras: { where: sql`"deletedAt" IS NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'OutfitItem',
        index: 'OutfitItem_clothingItemId_category_idx_64f63832',
        columns: ['clothingItemId', 'category'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'UserSettings',
        index: 'UserSettings_activeCharacterId_userId_idx_95f35ee0',
        columns: ['activeCharacterId', 'userId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'UserSettings',
        foreignKey: {
          name: 'UserSettings_activeCharacterId_userId_fkey',
          columns: ['activeCharacterId', 'userId'],
          references: { schema: 'public', table: 'Character', columns: ['id', 'ownerId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
