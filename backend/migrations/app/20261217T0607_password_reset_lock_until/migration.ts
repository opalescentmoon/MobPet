#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/63a0f538656fff451c3588f691195699b0f18456a2d46941aa84c2c7f625a171/contract';
import startContract from '../../snapshots/63a0f538656fff451c3588f691195699b0f18456a2d46941aa84c2c7f625a171/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/eac1b6f970109effe84f320c54c8eadfdf25a8e47ba0b328bcb41100c248e706/contract';
import endContract from '../../snapshots/eac1b6f970109effe84f320c54c8eadfdf25a8e47ba0b328bcb41100c248e706/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      ...this.renameColumn({
        schema: 'public',
        table: 'User',
        column: 'passwordResetLockedAt',
        to: 'passwordResetLockedUntil',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_reset_locked_after_5_83c97e83',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'user_reset_locked_after_5_5f934de7',
        expression: sql`"passwordResetFailedAttempts" <= 5 OR "passwordResetLockedUntil" IS NOT NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
