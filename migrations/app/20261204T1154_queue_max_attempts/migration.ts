#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1f3a70f36fb1ac2af3ab70033795c7df4d74b129792244d561cf99bfb55251ed/contract';
import endContract from '../../snapshots/1f3a70f36fb1ac2af3ab70033795c7df4d74b129792244d561cf99bfb55251ed/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a36ba0f64458380b4988436edb3e77121af544851ffb34ca3078915fc8ed9a47/contract';
import startContract from '../../snapshots/a36ba0f64458380b4988436edb3e77121af544851ffb34ca3078915fc8ed9a47/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  lit,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'DurableJob',
        column: col('maxAttempts', 'int4', {
          notNull: true,
          default: lit(5),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
