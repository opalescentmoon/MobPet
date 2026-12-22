#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5e0344a8117d4d95a87391db64bfb2511214f1c0ef8b5c507295848c7f7e4bce/contract';
import endContract from '../../snapshots/5e0344a8117d4d95a87391db64bfb2511214f1c0ef8b5c507295848c7f7e4bce/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/70159ac5704810aec93a5040769ae00bc5c10ed9d888e529b3ce5c74aed4cd04/contract';
import startContract from '../../snapshots/70159ac5704810aec93a5040769ae00bc5c10ed9d888e529b3ce5c74aed4cd04/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_category_check_aa954bdc',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_category_check_aa954bdc',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_slot_check_441b4b2b',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'ClothingItem',
        constraint: 'ClothingItem_category_check_4fd3a6ab',
        expression: sql`"category" IN ('TOP', 'BOTTOM', 'ACCESSORY', 'HAIRSTYLE', 'HAIR_FRONT', 'HAIR_BACK', 'EYES', 'IRIS', 'MOUTH', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_category_check_4fd3a6ab',
        expression: sql`"category" IN ('TOP', 'BOTTOM', 'ACCESSORY', 'HAIRSTYLE', 'HAIR_FRONT', 'HAIR_BACK', 'EYES', 'IRIS', 'MOUTH', 'OTHER')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OutfitItem',
        constraint: 'OutfitItem_slot_check_876592e1',
        expression: sql`"slot" IN ('TOP', 'BOTTOM', 'HAIRSTYLE', 'HAIR_FRONT', 'HAIR_BACK', 'EYES', 'IRIS', 'MOUTH', 'ACCESSORY_1', 'ACCESSORY_2', 'ACCESSORY_3', 'OTHER')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
