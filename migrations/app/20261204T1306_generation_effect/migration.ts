#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1f7a6fcc987e010733a26b6072eb4808f84216e4dec2a0bdebc72a457391c433/contract';
import startContract from '../../snapshots/1f7a6fcc987e010733a26b6072eb4808f84216e4dec2a0bdebc72a457391c433/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/820db657df1197d99931b749611f8e184a1d7351464a51301260d50d001e2732/contract';
import endContract from '../../snapshots/820db657df1197d99931b749611f8e184a1d7351464a51301260d50d001e2732/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Generation',
        column: col('effectStartedAt', 'timestamptz(3)', {
          codecRef: {
            codecId: 'pg/timestamptz-date@1',
            typeParams: { precision: 3 },
          },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Generation',
        column: col('inputSnapshot', 'json', {
          codecRef: { codecId: 'pg/json@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
