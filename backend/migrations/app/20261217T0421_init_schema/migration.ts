#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/3ce2c42d295ed486405b864ed38dc4aea4f0fafd9b626de06ba59f851a790910/contract';
import endContract from '../../snapshots/3ce2c42d295ed486405b864ed38dc4aea4f0fafd9b626de06ba59f851a790910/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'AppConfiguration',
        columns: [
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('value', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Character',
        columns: [
          col('additionalPrompt', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('avatarAssetId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('bio', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('deletedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('gender', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isArchived', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('isFavorite', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ownerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('personality', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('styleRules', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('templateId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userNickname', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Character_styleRules_elem_not_null_9293e909',
            sql`array_position("styleRules", NULL) IS NULL`,
          ),
          checkExpression('character_name_not_blank_8e77c20d', sql`length(btrim("name")) > 0`),
          checkExpression(
            'character_profile_limits_b166233e',
            sql`length("name") <= 60 AND length("bio") <= 2000 AND length("personality") <= 2000 AND cardinality("styleRules") <= 30 AND ("gender" IS NULL OR length("gender") <= 40) AND ("userNickname" IS NULL OR length("userNickname") <= 60) AND ("additionalPrompt" IS NULL OR length("additionalPrompt") <= 4000)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'CharacterAsset',
        columns: [
          col('assetId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('assetType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isPrimary', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('label', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'CharacterAsset_assetType_check_5ab321a9',
            sql`"assetType" IN ('AVATAR', 'EXPRESSION', 'FULL_BODY', 'REFERENCE', 'OTHER')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'CharacterMemory',
        columns: [
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('confidence', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('importance', 'int4', {
            notNull: true,
            default: lit(50),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('lastAccessedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('sourceConversationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'CharacterMemory_category_check_2a06f787',
            sql`"category" IN ('USER_PREFERENCE', 'PERSONAL_INFORMATION', 'IMPORTANT_EVENT', 'RELATIONSHIP', 'SHARED_EXPERIENCE', 'INTEREST', 'OTHER')`,
          ),
          checkExpression(
            'CharacterMemory_status_check_b7c57345',
            sql`"status" IN ('ACTIVE', 'ARCHIVED', 'DELETED')`,
          ),
          checkExpression(
            'memory_confidence_range_b102fa25',
            sql`"confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)`,
          ),
          checkExpression('memory_content_not_blank_5f7e2bb4', sql`length(btrim("content")) > 0`),
          checkExpression('memory_importance_range_cdb08935', sql`"importance" BETWEEN 0 AND 100`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'CharacterPromptVersion',
        columns: [
          col('additionalPromptSnapshot', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('bioSnapshot', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('personalitySnapshot', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('styleRulesSnapshot', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'CharacterPromptVersion_styleRulesSnapshot_elem_not_nul_e2210856',
            sql`array_position("styleRulesSnapshot", NULL) IS NULL`,
          ),
          checkExpression('prompt_version_positive_efd86c31', sql`"version" >= 1`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'CharacterTemplate',
        columns: [
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('defaultAdditionalPrompt', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('defaultAvatarAssetId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('defaultBio', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('defaultGender', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('defaultPersonality', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('defaultStyleRules', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('description', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isPublished', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'CharacterTemplate_defaultStyleRules_elem_not_null_13072de2',
            sql`array_position("defaultStyleRules", NULL) IS NULL`,
          ),
          checkExpression(
            'character_template_name_not_blank_8e77c20d',
            sql`length(btrim("name")) > 0`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'CharacterWardrobeItem',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('clothingItemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isUnlocked', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('unlockedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ClothingItem',
        columns: [
          col('assetId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isAvailable', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('price', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('rarity', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'ClothingItem_category_check_1be197ba',
            sql`"category" IN ('TOP', 'BOTTOM', 'DRESS', 'OUTERWEAR', 'SHOES', 'ACCESSORY', 'HAIRSTYLE', 'OTHER')`,
          ),
          checkExpression(
            'ClothingItem_rarity_check_e43fc6e6',
            sql`"rarity" IN ('COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY')`,
          ),
          checkExpression(
            'clothing_price_non_negative_853b38e8',
            sql`"price" IS NULL OR "price" >= 0`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Conversation',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('deletedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isArchived', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('isPinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('lastMessageAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ConversationSummary',
        columns: [
          col('conversationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('lastIncludedMessageId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('summary', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'CrisisContact',
        columns: [
          col('countryCode', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isActive', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('isVerified', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('kind', 'text', {
            notNull: true,
            default: lit('CRISIS_LINE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('phoneNumber', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('region', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('verificationSource', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('verifiedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'CrisisContact_kind_check_e50c5f84',
            sql`"kind" IN ('CRISIS_LINE', 'EMERGENCY')`,
          ),
          checkExpression(
            'crisis_contact_country_code_da38685a',
            sql`"countryCode" ~ '^[A-Z]{2}$'`,
          ),
          checkExpression(
            'crisis_contact_verified_has_evidence_ef89a2fc',
            sql`NOT "isVerified" OR ("verificationSource" IS NOT NULL AND "verifiedAt" IS NOT NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'EmailVerificationToken',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('tokenHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('usedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'EquippedOutfit',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('equippedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('outfitId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'GenerationRequest',
        columns: [
          col('assistantMessageId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('attemptCount', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('cancelledAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('completedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('conversationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('idempotencyKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastError', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('leaseExpiresAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('requestFingerprint', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('startedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('userMessageId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'GenerationRequest_status_check_da3c298e',
            sql`"status" IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCEL_REQUESTED', 'CANCELLED')`,
          ),
          checkExpression('generation_attempts_non_negative_4af2da32', sql`"attemptCount" >= 0`),
          checkExpression(
            'generation_cancelled_has_timestamp_13db13a8',
            sql`"status" <> 'CANCELLED' OR "cancelledAt" IS NOT NULL`,
          ),
          checkExpression(
            'generation_completed_has_timestamp_34f55d12',
            sql`"status" <> 'COMPLETED' OR "completedAt" IS NOT NULL`,
          ),
          checkExpression(
            'generation_distinct_messages_661cec1c',
            sql`"assistantMessageId" IS NULL OR "assistantMessageId" <> "userMessageId"`,
          ),
          checkExpression(
            'generation_fingerprint_not_empty_9b0ed57c',
            sql`length("requestFingerprint") > 0`,
          ),
          checkExpression(
            'generation_processing_has_lease_c6f09aea',
            sql`"status" <> 'PROCESSING' OR ("leaseExpiresAt" IS NOT NULL AND "startedAt" IS NOT NULL)`,
          ),
          checkExpression(
            'generation_reply_iff_completed_054b0f20',
            sql`("status" = 'COMPLETED') = ("assistantMessageId" IS NOT NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'MediaAsset',
        columns: [
          col('assetCategory', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('fileSize', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('height', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('mimeType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('originalFilename', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('ownerId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('storageKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('storageProvider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('width', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'MediaAsset_assetCategory_check_dfc9ee29',
            sql`"assetCategory" IN ('USER_AVATAR', 'CHARACTER_AVATAR', 'CHARACTER_EXPRESSION', 'CHARACTER_REFERENCE', 'WARDROBE_ITEM', 'OUTFIT_THUMBNAIL', 'MESSAGE_ATTACHMENT', 'OTHER')`,
          ),
          checkExpression(
            'MediaAsset_storageProvider_check_2b68c587',
            sql`"storageProvider" IN ('LOCAL', 'S3', 'GCS', 'R2', 'AZURE_BLOB')`,
          ),
          checkExpression(
            'media_asset_dimensions_0e3463c4',
            sql`"fileSize" >= 0 AND ("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'MemorySource',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('conversationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('memoryId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('messageId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('sourceType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'MemorySource_sourceType_check_7f3431f4',
            sql`"sourceType" IN ('MESSAGE', 'CONVERSATION', 'SUMMARY', 'MANUAL', 'SYSTEM')`,
          ),
          checkExpression(
            'memory_source_conversation_type_07d01e86',
            sql`"sourceType" NOT IN ('CONVERSATION', 'SUMMARY') OR "conversationId" IS NOT NULL`,
          ),
          checkExpression(
            'memory_source_message_needs_conversation_691426f0',
            sql`"messageId" IS NULL OR "conversationId" IS NOT NULL`,
          ),
          checkExpression(
            'memory_source_message_type_cd00a08a',
            sql`"sourceType" <> 'MESSAGE' OR "messageId" IS NOT NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Message',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('contentType', 'text', {
            notNull: true,
            default: lit('TEXT'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('conversationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('deletedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('editedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('replyToMessageId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('safetyCategories', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('safetyMetadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Message_contentType_check_1d0cf640',
            sql`"contentType" IN ('TEXT', 'IMAGE', 'AUDIO', 'FILE')`,
          ),
          checkExpression(
            'Message_role_check_ca7958fc',
            sql`"role" IN ('USER', 'ASSISTANT', 'SYSTEM')`,
          ),
          checkExpression(
            'Message_safetyCategories_elem_not_null_6f6cb1ad',
            sql`array_position("safetyCategories", NULL) IS NULL`,
          ),
          checkExpression(
            'message_not_reply_to_self_8ec006e2',
            sql`"replyToMessageId" IS NULL OR "replyToMessageId" <> "id"`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'MessageAttachment',
        columns: [
          col('assetId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('attachmentType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('messageId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'MessageAttachment_attachmentType_check_f41590d3',
            sql`"attachmentType" IN ('IMAGE', 'AUDIO', 'FILE')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'OAuthAccount',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('providerAccountId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'oauth_provider_normalized_920e0235',
            sql`"provider" = lower("provider") AND length("provider") > 0`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Outfit',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('isFavorite', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('thumbnailAssetId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('outfit_name_not_blank_8e77c20d', sql`length(btrim("name")) > 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'OutfitItem',
        columns: [
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('clothingItemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('outfitId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('slot', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'OutfitItem_category_check_1be197ba',
            sql`"category" IN ('TOP', 'BOTTOM', 'DRESS', 'OUTERWEAR', 'SHOES', 'ACCESSORY', 'HAIRSTYLE', 'OTHER')`,
          ),
          checkExpression(
            'OutfitItem_slot_check_74d446e3',
            sql`"slot" IN ('TOP', 'BOTTOM', 'DRESS', 'OUTERWEAR', 'SHOES', 'HAIRSTYLE', 'ACCESSORY_1', 'ACCESSORY_2', 'ACCESSORY_3', 'OTHER')`,
          ),
          checkExpression(
            'outfit_item_slot_fits_category_4d90f182',
            sql`("category" = 'ACCESSORY' AND "slot" IN ('ACCESSORY_1', 'ACCESSORY_2', 'ACCESSORY_3')) OR ("category" <> 'ACCESSORY' AND "slot" = "category")`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'PasswordResetToken',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('tokenHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('usedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'RelationshipEvent',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('dedupeKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('eventType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('experienceChange', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('pointsChange', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('relationshipProfileId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('sourceConversationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('sourceMessageId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'relationship_event_message_needs_conversation_21e612d9',
            sql`"sourceMessageId" IS NULL OR "sourceConversationId" IS NOT NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'RelationshipMilestone',
        columns: [
          col('achievedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('milestoneKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'RelationshipProfile',
        columns: [
          col('characterId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('experiencePoints', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('level', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('relationshipPoints', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('relationshipStage', 'text', {
            notNull: true,
            default: lit('NEW'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'relationship_profile_non_negative_4b6de1d1',
            sql`"relationshipPoints" >= 0 AND "experiencePoints" >= 0 AND "level" >= 1`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'SafetyEvent',
        columns: [
          col('actionsTaken', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('categories', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('conversationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('generationRequestId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('messageId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('userId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'SafetyEvent_actionsTaken_check_5cb0a674',
            sql`array_remove("actionsTaken", NULL) <@ '{"SAFETY_INSTRUCTIONS_APPLIED","CONTENT_SAFETY_INSTRUCTIONS_APPLIED","CRISIS_RESOURCES_SHOWN","SUPPORT_FALLBACK_SHOWN"}'`,
          ),
          checkExpression(
            'SafetyEvent_actionsTaken_elem_not_null_204ced41',
            sql`array_position("actionsTaken", NULL) IS NULL`,
          ),
          checkExpression(
            'SafetyEvent_categories_elem_not_null_959d4498',
            sql`array_position("categories", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Session',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('lastUsedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('revokedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('tokenHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('session_expires_after_created_ba6ba4ee', sql`"expiresAt" > "createdAt"`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'User',
        columns: [
          col('avatarAssetId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('deletedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('displayName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('emailVerifiedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('passwordHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'user_email_normalized_9cb8a070',
            sql`"email" = lower("email") AND length("email") > 0`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'UserInventoryItem',
        columns: [
          col('acquiredAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('acquisitionSource', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('clothingItemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('quantity', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('inventory_quantity_positive_fc510296', sql`"quantity" > 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'UserSettings',
        columns: [
          col('accessibilitySettings', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('language', 'text', {
            notNull: true,
            default: lit('id'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('notificationEnabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('privacySettings', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('soundEnabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('theme', 'text', {
            notNull: true,
            default: lit('SYSTEM'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'UserSettings_theme_check_8c3dafea',
            sql`"theme" IN ('SYSTEM', 'LIGHT', 'DARK')`,
          ),
          checkExpression('user_settings_language_not_empty_d05b2fb6', sql`length("language") > 0`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'AppConfiguration',
        constraint: 'AppConfiguration_key_key',
        columns: ['key'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Character',
        constraint: 'Character_id_ownerId_key',
        columns: ['id', 'ownerId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CharacterAsset',
        constraint: 'CharacterAsset_characterId_assetId_key',
        columns: ['characterId', 'assetId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CharacterMemory',
        constraint: 'CharacterMemory_id_characterId_key',
        columns: ['id', 'characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CharacterPromptVersion',
        constraint: 'CharacterPromptVersion_characterId_version_key',
        columns: ['characterId', 'version'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CharacterTemplate',
        constraint: 'CharacterTemplate_slug_key',
        columns: ['slug'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CharacterWardrobeItem',
        constraint: 'CharacterWardrobeItem_characterId_clothingItemId_key',
        columns: ['characterId', 'clothingItemId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_id_category_key',
        columns: ['id', 'category'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_slug_key',
        columns: ['slug'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Conversation',
        constraint: 'Conversation_id_characterId_key',
        columns: ['id', 'characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Conversation',
        constraint: 'Conversation_id_userId_key',
        columns: ['id', 'userId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CrisisContact',
        constraint: 'CrisisContact_countryCode_phoneNumber_key',
        columns: ['countryCode', 'phoneNumber'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'EmailVerificationToken',
        constraint: 'EmailVerificationToken_tokenHash_key',
        columns: ['tokenHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'EquippedOutfit',
        constraint: 'EquippedOutfit_characterId_key',
        columns: ['characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'EquippedOutfit',
        constraint: 'EquippedOutfit_outfitId_characterId_key',
        columns: ['outfitId', 'characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GenerationRequest',
        constraint: 'GenerationRequest_assistantMessageId_conversationId_key',
        columns: ['assistantMessageId', 'conversationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GenerationRequest',
        constraint: 'GenerationRequest_assistantMessageId_key',
        columns: ['assistantMessageId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GenerationRequest',
        constraint: 'GenerationRequest_userId_idempotencyKey_key',
        columns: ['userId', 'idempotencyKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GenerationRequest',
        constraint: 'GenerationRequest_userMessageId_conversationId_key',
        columns: ['userMessageId', 'conversationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GenerationRequest',
        constraint: 'GenerationRequest_userMessageId_key',
        columns: ['userMessageId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'MediaAsset',
        constraint: 'MediaAsset_storageProvider_storageKey_key',
        columns: ['storageProvider', 'storageKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'MemorySource',
        constraint: 'MemorySource_memoryId_messageId_key',
        columns: ['memoryId', 'messageId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Message',
        constraint: 'Message_id_conversationId_key',
        columns: ['id', 'conversationId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'MessageAttachment',
        constraint: 'MessageAttachment_messageId_assetId_key',
        columns: ['messageId', 'assetId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'OAuthAccount',
        constraint: 'OAuthAccount_provider_providerAccountId_key',
        columns: ['provider', 'providerAccountId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'OAuthAccount',
        constraint: 'OAuthAccount_userId_provider_key',
        columns: ['userId', 'provider'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Outfit',
        constraint: 'Outfit_id_characterId_key',
        columns: ['id', 'characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_outfitId_clothingItemId_key',
        columns: ['outfitId', 'clothingItemId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_outfitId_slot_key',
        columns: ['outfitId', 'slot'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PasswordResetToken',
        constraint: 'PasswordResetToken_tokenHash_key',
        columns: ['tokenHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RelationshipEvent',
        constraint: 'RelationshipEvent_relationshipProfileId_dedupeKey_key',
        columns: ['relationshipProfileId', 'dedupeKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RelationshipMilestone',
        constraint: 'RelationshipMilestone_characterId_milestoneKey_key',
        columns: ['characterId', 'milestoneKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RelationshipProfile',
        constraint: 'RelationshipProfile_characterId_key',
        columns: ['characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RelationshipProfile',
        constraint: 'RelationshipProfile_id_characterId_key',
        columns: ['id', 'characterId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SafetyEvent',
        constraint: 'SafetyEvent_generationRequestId_key',
        columns: ['generationRequestId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Session',
        constraint: 'Session_tokenHash_key',
        columns: ['tokenHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'User',
        constraint: 'User_email_key',
        columns: ['email'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'UserInventoryItem',
        constraint: 'UserInventoryItem_userId_clothingItemId_key',
        columns: ['userId', 'clothingItemId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'UserSettings',
        constraint: 'UserSettings_userId_key',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Character',
        index: 'Character_avatarAssetId_idx_58af6986',
        columns: ['avatarAssetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Character',
        index: 'Character_ownerId_isArchived_idx_7c1a2e48',
        columns: ['ownerId', 'isArchived'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Character',
        index: 'Character_templateId_idx_19e0d972',
        columns: ['templateId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterAsset',
        index: 'CharacterAsset_assetId_idx_4ebe630a',
        columns: ['assetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterAsset',
        index: 'character_asset_one_primary_e22d5ceb',
        columns: ['characterId', 'assetType'],
        extras: { where: sql`"isPrimary"`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterMemory',
        index: 'CharacterMemory_characterId_status_idx_1531c427',
        columns: ['characterId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterMemory',
        index: 'CharacterMemory_sourceConversationId_characterId_idx_a360524d',
        columns: ['sourceConversationId', 'characterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterMemory',
        index: 'CharacterMemory_userId_status_idx_e4a128ba',
        columns: ['userId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterTemplate',
        index: 'CharacterTemplate_category_isPublished_idx_a76d79f2',
        columns: ['category', 'isPublished'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterTemplate',
        index: 'CharacterTemplate_defaultAvatarAssetId_idx_e433c6bc',
        columns: ['defaultAvatarAssetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CharacterWardrobeItem',
        index: 'CharacterWardrobeItem_userId_clothingItemId_idx_3f070815',
        columns: ['userId', 'clothingItemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ClothingItem',
        index: 'ClothingItem_assetId_idx_4ebe630a',
        columns: ['assetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ClothingItem',
        index: 'ClothingItem_category_isAvailable_idx_df92d2c4',
        columns: ['category', 'isAvailable'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Conversation',
        index: 'Conversation_characterId_userId_idx_14ef1f27',
        columns: ['characterId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Conversation',
        index: 'Conversation_userId_characterId_idx_8f08aeeb',
        columns: ['userId', 'characterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Conversation',
        index: 'Conversation_userId_lastMessageAt_idx_678b62d4',
        columns: ['userId', 'lastMessageAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ConversationSummary',
        index: 'ConversationSummary_conversationId_createdAt_idx_44d4ac61',
        columns: ['conversationId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ConversationSummary',
        index: 'ConversationSummary_lastIncludedMessageId_conversation_c9b80259',
        columns: ['lastIncludedMessageId', 'conversationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CrisisContact',
        index: 'CrisisContact_countryCode_isActive_idx_70d1b365',
        columns: ['countryCode', 'isActive'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'EmailVerificationToken',
        index: 'EmailVerificationToken_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GenerationRequest',
        index: 'GenerationRequest_conversationId_userId_idx_9c5af0db',
        columns: ['conversationId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GenerationRequest',
        index: 'GenerationRequest_status_leaseExpiresAt_idx_deb45984',
        columns: ['status', 'leaseExpiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GenerationRequest',
        index: 'GenerationRequest_status_updatedAt_idx_29f913bb',
        columns: ['status', 'updatedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GenerationRequest',
        index: 'GenerationRequest_userId_createdAt_idx_f726f04a',
        columns: ['userId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MediaAsset',
        index: 'MediaAsset_ownerId_idx_e2d0c1ef',
        columns: ['ownerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MemorySource',
        index: 'MemorySource_conversationId_characterId_idx_1f6b8a1d',
        columns: ['conversationId', 'characterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MemorySource',
        index: 'MemorySource_memoryId_characterId_idx_bf08942c',
        columns: ['memoryId', 'characterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MemorySource',
        index: 'MemorySource_messageId_conversationId_idx_184282b5',
        columns: ['messageId', 'conversationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Message',
        index: 'Message_conversationId_createdAt_id_idx_64243861',
        columns: ['conversationId', 'createdAt', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Message',
        index: 'Message_replyToMessageId_conversationId_idx_27bfaf5d',
        columns: ['replyToMessageId', 'conversationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'MessageAttachment',
        index: 'MessageAttachment_assetId_idx_4ebe630a',
        columns: ['assetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Outfit',
        index: 'Outfit_characterId_idx_2423fe9d',
        columns: ['characterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Outfit',
        index: 'Outfit_thumbnailAssetId_idx_0ee12b6c',
        columns: ['thumbnailAssetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'OutfitItem',
        index: 'OutfitItem_characterId_clothingItemId_idx_b9100736',
        columns: ['characterId', 'clothingItemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PasswordResetToken',
        index: 'PasswordResetToken_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RelationshipEvent',
        index: 'RelationshipEvent_relationshipProfileId_createdAt_idx_731e43ca',
        columns: ['relationshipProfileId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RelationshipEvent',
        index: 'RelationshipEvent_sourceConversationId_characterId_idx_a360524d',
        columns: ['sourceConversationId', 'characterId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RelationshipEvent',
        index: 'RelationshipEvent_sourceMessageId_sourceConversationId_57131826',
        columns: ['sourceMessageId', 'sourceConversationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SafetyEvent',
        index: 'SafetyEvent_conversationId_idx_669215a6',
        columns: ['conversationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SafetyEvent',
        index: 'SafetyEvent_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SafetyEvent',
        index: 'SafetyEvent_messageId_idx_3cdded8d',
        columns: ['messageId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SafetyEvent',
        index: 'SafetyEvent_userId_createdAt_idx_f726f04a',
        columns: ['userId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Session',
        index: 'Session_userId_expiresAt_idx_9721b56d',
        columns: ['userId', 'expiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'User',
        index: 'User_avatarAssetId_idx_58af6986',
        columns: ['avatarAssetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'UserInventoryItem',
        index: 'UserInventoryItem_clothingItemId_idx_ecab9395',
        columns: ['clothingItemId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Character',
        foreignKey: {
          name: 'Character_avatarAssetId_fkey',
          columns: ['avatarAssetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Character',
        foreignKey: {
          name: 'Character_templateId_fkey',
          columns: ['templateId'],
          references: { schema: 'public', table: 'CharacterTemplate', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Character',
        foreignKey: {
          name: 'Character_ownerId_fkey',
          columns: ['ownerId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterAsset',
        foreignKey: {
          name: 'CharacterAsset_assetId_fkey',
          columns: ['assetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterAsset',
        foreignKey: {
          name: 'CharacterAsset_characterId_fkey',
          columns: ['characterId'],
          references: { schema: 'public', table: 'Character', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterMemory',
        foreignKey: {
          name: 'CharacterMemory_sourceConversationId_characterId_fkey',
          columns: ['sourceConversationId', 'characterId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id', 'characterId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterMemory',
        foreignKey: {
          name: 'CharacterMemory_characterId_userId_fkey',
          columns: ['characterId', 'userId'],
          references: { schema: 'public', table: 'Character', columns: ['id', 'ownerId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterPromptVersion',
        foreignKey: {
          name: 'CharacterPromptVersion_characterId_fkey',
          columns: ['characterId'],
          references: { schema: 'public', table: 'Character', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterTemplate',
        foreignKey: {
          name: 'CharacterTemplate_defaultAvatarAssetId_fkey',
          columns: ['defaultAvatarAssetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterWardrobeItem',
        foreignKey: {
          name: 'CharacterWardrobeItem_userId_clothingItemId_fkey',
          columns: ['userId', 'clothingItemId'],
          references: {
            schema: 'public',
            table: 'UserInventoryItem',
            columns: ['userId', 'clothingItemId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CharacterWardrobeItem',
        foreignKey: {
          name: 'CharacterWardrobeItem_characterId_userId_fkey',
          columns: ['characterId', 'userId'],
          references: { schema: 'public', table: 'Character', columns: ['id', 'ownerId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ClothingItem',
        foreignKey: {
          name: 'ClothingItem_assetId_fkey',
          columns: ['assetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Conversation',
        foreignKey: {
          name: 'Conversation_characterId_userId_fkey',
          columns: ['characterId', 'userId'],
          references: { schema: 'public', table: 'Character', columns: ['id', 'ownerId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Conversation',
        foreignKey: {
          name: 'Conversation_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ConversationSummary',
        foreignKey: {
          name: 'ConversationSummary_lastIncludedMessageId_conversationId_fkey',
          columns: ['lastIncludedMessageId', 'conversationId'],
          references: { schema: 'public', table: 'Message', columns: ['id', 'conversationId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ConversationSummary',
        foreignKey: {
          name: 'ConversationSummary_conversationId_fkey',
          columns: ['conversationId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'EmailVerificationToken',
        foreignKey: {
          name: 'EmailVerificationToken_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'EquippedOutfit',
        foreignKey: {
          name: 'EquippedOutfit_characterId_fkey',
          columns: ['characterId'],
          references: { schema: 'public', table: 'Character', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'EquippedOutfit',
        foreignKey: {
          name: 'EquippedOutfit_outfitId_characterId_fkey',
          columns: ['outfitId', 'characterId'],
          references: { schema: 'public', table: 'Outfit', columns: ['id', 'characterId'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'GenerationRequest',
        foreignKey: {
          name: 'GenerationRequest_conversationId_userId_fkey',
          columns: ['conversationId', 'userId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id', 'userId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'GenerationRequest',
        foreignKey: {
          name: 'GenerationRequest_assistantMessageId_conversationId_fkey',
          columns: ['assistantMessageId', 'conversationId'],
          references: { schema: 'public', table: 'Message', columns: ['id', 'conversationId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'GenerationRequest',
        foreignKey: {
          name: 'GenerationRequest_userMessageId_conversationId_fkey',
          columns: ['userMessageId', 'conversationId'],
          references: { schema: 'public', table: 'Message', columns: ['id', 'conversationId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MediaAsset',
        foreignKey: {
          name: 'MediaAsset_ownerId_fkey',
          columns: ['ownerId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MemorySource',
        foreignKey: {
          name: 'MemorySource_conversationId_characterId_fkey',
          columns: ['conversationId', 'characterId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id', 'characterId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MemorySource',
        foreignKey: {
          name: 'MemorySource_memoryId_characterId_fkey',
          columns: ['memoryId', 'characterId'],
          references: {
            schema: 'public',
            table: 'CharacterMemory',
            columns: ['id', 'characterId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MemorySource',
        foreignKey: {
          name: 'MemorySource_messageId_conversationId_fkey',
          columns: ['messageId', 'conversationId'],
          references: { schema: 'public', table: 'Message', columns: ['id', 'conversationId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Message',
        foreignKey: {
          name: 'Message_replyToMessageId_conversationId_fkey',
          columns: ['replyToMessageId', 'conversationId'],
          references: { schema: 'public', table: 'Message', columns: ['id', 'conversationId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Message',
        foreignKey: {
          name: 'Message_conversationId_fkey',
          columns: ['conversationId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MessageAttachment',
        foreignKey: {
          name: 'MessageAttachment_assetId_fkey',
          columns: ['assetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'MessageAttachment',
        foreignKey: {
          name: 'MessageAttachment_messageId_fkey',
          columns: ['messageId'],
          references: { schema: 'public', table: 'Message', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OAuthAccount',
        foreignKey: {
          name: 'OAuthAccount_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Outfit',
        foreignKey: {
          name: 'Outfit_thumbnailAssetId_fkey',
          columns: ['thumbnailAssetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Outfit',
        foreignKey: {
          name: 'Outfit_characterId_fkey',
          columns: ['characterId'],
          references: { schema: 'public', table: 'Character', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OutfitItem',
        foreignKey: {
          name: 'OutfitItem_characterId_clothingItemId_fkey',
          columns: ['characterId', 'clothingItemId'],
          references: {
            schema: 'public',
            table: 'CharacterWardrobeItem',
            columns: ['characterId', 'clothingItemId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OutfitItem',
        foreignKey: {
          name: 'OutfitItem_outfitId_characterId_fkey',
          columns: ['outfitId', 'characterId'],
          references: { schema: 'public', table: 'Outfit', columns: ['id', 'characterId'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OutfitItem',
        foreignKey: {
          name: 'OutfitItem_clothingItemId_category_fkey',
          columns: ['clothingItemId', 'category'],
          references: { schema: 'public', table: 'ClothingItem', columns: ['id', 'category'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PasswordResetToken',
        foreignKey: {
          name: 'PasswordResetToken_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RelationshipEvent',
        foreignKey: {
          name: 'RelationshipEvent_sourceConversationId_characterId_fkey',
          columns: ['sourceConversationId', 'characterId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id', 'characterId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RelationshipEvent',
        foreignKey: {
          name: 'RelationshipEvent_sourceMessageId_sourceConversationId_fkey',
          columns: ['sourceMessageId', 'sourceConversationId'],
          references: { schema: 'public', table: 'Message', columns: ['id', 'conversationId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RelationshipEvent',
        foreignKey: {
          name: 'RelationshipEvent_relationshipProfileId_characterId_fkey',
          columns: ['relationshipProfileId', 'characterId'],
          references: {
            schema: 'public',
            table: 'RelationshipProfile',
            columns: ['id', 'characterId'],
          },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RelationshipMilestone',
        foreignKey: {
          name: 'RelationshipMilestone_characterId_fkey',
          columns: ['characterId'],
          references: { schema: 'public', table: 'Character', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RelationshipProfile',
        foreignKey: {
          name: 'RelationshipProfile_characterId_fkey',
          columns: ['characterId'],
          references: { schema: 'public', table: 'Character', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SafetyEvent',
        foreignKey: {
          name: 'SafetyEvent_conversationId_fkey',
          columns: ['conversationId'],
          references: { schema: 'public', table: 'Conversation', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SafetyEvent',
        foreignKey: {
          name: 'SafetyEvent_messageId_fkey',
          columns: ['messageId'],
          references: { schema: 'public', table: 'Message', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SafetyEvent',
        foreignKey: {
          name: 'SafetyEvent_generationRequestId_fkey',
          columns: ['generationRequestId'],
          references: { schema: 'public', table: 'GenerationRequest', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SafetyEvent',
        foreignKey: {
          name: 'SafetyEvent_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Session',
        foreignKey: {
          name: 'Session_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'User',
        foreignKey: {
          name: 'User_avatarAssetId_fkey',
          columns: ['avatarAssetId'],
          references: { schema: 'public', table: 'MediaAsset', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'UserInventoryItem',
        foreignKey: {
          name: 'UserInventoryItem_clothingItemId_fkey',
          columns: ['clothingItemId'],
          references: { schema: 'public', table: 'ClothingItem', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'UserInventoryItem',
        foreignKey: {
          name: 'UserInventoryItem_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'UserSettings',
        foreignKey: {
          name: 'UserSettings_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
