#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/36be2973c60aa84517c54bdf65fdfb26e9c64bdad1a8b7a4b10ef781f74fb570/contract';
import startContract from '../../snapshots/36be2973c60aa84517c54bdf65fdfb26e9c64bdad1a8b7a4b10ef781f74fb570/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/63a0f538656fff451c3588f691195699b0f18456a2d46941aa84c2c7f625a171/contract';
import endContract from '../../snapshots/63a0f538656fff451c3588f691195699b0f18456a2d46941aa84c2c7f625a171/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('passwordResetFailedAttempts', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('passwordResetLockedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_email_has_at_dbc20458',
        expression: sql`position('@' in "email") > 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_reset_attempts_non_negative_5caebc6c',
        expression: sql`"passwordResetFailedAttempts" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_reset_locked_after_5_83c97e83',
        expression: sql`"passwordResetFailedAttempts" <= 5 OR "passwordResetLockedAt" IS NOT NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
