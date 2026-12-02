#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/b2d1b27857549261e30c2130ffe05d7a35c156171625464d46ef443ae0a0d0c8/contract';
import endContract from '../../snapshots/b2d1b27857549261e30c2130ffe05d7a35c156171625464d46ef443ae0a0d0c8/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  primaryKey,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'MigrationProbe',
        columns: [
          col('id', 'SERIAL', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('note', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
