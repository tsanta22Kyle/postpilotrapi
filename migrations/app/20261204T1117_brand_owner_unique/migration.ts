#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/030abf55dc5f144f2d95227283ec968824035269175aa81ddae04a5e227abdd0/contract';
import startContract from '../../snapshots/030abf55dc5f144f2d95227283ec968824035269175aa81ddae04a5e227abdd0/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f2b5ba0664d0607752c8de41636e104051962416c8b928a421293e8f5e25f523/contract';
import endContract from '../../snapshots/f2b5ba0664d0607752c8de41636e104051962416c8b928a421293e8f5e25f523/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createIndex({
        schema: 'public',
        table: 'BrandMembership',
        index: 'brand_one_active_owner_7eb8904a',
        columns: ['brandId'],
        extras: {
          where: sql`("role" = 'OWNER' AND "revokedAt" IS NULL)`,
          unique: true,
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
