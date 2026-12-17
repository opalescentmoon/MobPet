#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/3ce2c42d295ed486405b864ed38dc4aea4f0fafd9b626de06ba59f851a790910/contract';
import startContract from '../../snapshots/3ce2c42d295ed486405b864ed38dc4aea4f0fafd9b626de06ba59f851a790910/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e1867faa526d4bdee7a809f8f97fe0bad3fc30889777b1643c0a8655536a1a90/contract';
import endContract from '../../snapshots/e1867faa526d4bdee7a809f8f97fe0bad3fc30889777b1643c0a8655536a1a90/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'GenerationRequest',
        column: col('leaseToken', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'GenerationRequest',
        constraint: 'generation_processing_has_token_34d9aa1d',
        expression: sql`"status" <> 'PROCESSING' OR "leaseToken" IS NOT NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
