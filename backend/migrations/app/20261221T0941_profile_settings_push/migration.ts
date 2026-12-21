#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/70159ac5704810aec93a5040769ae00bc5c10ed9d888e529b3ce5c74aed4cd04/contract';
import endContract from '../../snapshots/70159ac5704810aec93a5040769ae00bc5c10ed9d888e529b3ce5c74aed4cd04/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/eac1b6f970109effe84f320c54c8eadfdf25a8e47ba0b328bcb41100c248e706/contract';
import startContract from '../../snapshots/eac1b6f970109effe84f320c54c8eadfdf25a8e47ba0b328bcb41100c248e706/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Character',
        constraint: 'character_profile_limits_b166233e',
      }),
      this.createTable({
        schema: 'public',
        table: 'PushDevice',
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
          col('platform', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sessionId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('token', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('push_device_platform_57ee607f', sql`"platform" IN ('android', 'ios')`),
          checkExpression(
            'push_device_token_length_ddf67fc8',
            sql`length("token") BETWEEN 1 AND 4096`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('birthday', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'UserSettings',
        column: col('inactivityNotifiedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'UserSettings',
        column: col('lastChatActivityAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Character',
        constraint: 'character_profile_limits_bf097a1d',
        expression: sql`length("name") <= 60 AND length("bio") <= 800 AND length("personality") <= 500 AND cardinality("styleRules") <= 30 AND ("gender" IS NULL OR length("gender") <= 40) AND ("userNickname" IS NULL OR length("userNickname") <= 60) AND ("additionalPrompt" IS NULL OR length("additionalPrompt") <= 4000)`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'PushDevice',
        constraint: 'PushDevice_token_key',
        columns: ['token'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_display_name_length_ecc9c3b7',
        expression: sql`"displayName" IS NULL OR length("displayName") <= 60`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'PushDevice',
        index: 'PushDevice_sessionId_idx_29f415d4',
        columns: ['sessionId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PushDevice',
        index: 'PushDevice_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'UserSettings',
        index: 'user_settings_inactivity_sweep_62c06556',
        columns: ['notificationEnabled', 'lastChatActivityAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PushDevice',
        foreignKey: {
          name: 'PushDevice_sessionId_fkey',
          columns: ['sessionId'],
          references: { schema: 'public', table: 'Session', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PushDevice',
        foreignKey: {
          name: 'PushDevice_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
