#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/860679b29a16872ee3622f553d20cd112194c6ec0663e44a1899526ca66f143c/contract';
import startContract from '../../snapshots/860679b29a16872ee3622f553d20cd112194c6ec0663e44a1899526ca66f143c/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/dce71572372e7bbed7288eb98edd29c472f7a2884acaa276b95a9073315a78fc/contract';
import endContract from '../../snapshots/dce71572372e7bbed7288eb98edd29c472f7a2884acaa276b95a9073315a78fc/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Publication',
        column: col('contentSnapshot', 'json', {
          codecRef: { codecId: 'pg/json@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
