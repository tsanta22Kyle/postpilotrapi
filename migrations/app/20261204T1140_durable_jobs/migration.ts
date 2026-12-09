#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/245e20787a9d0e785fb8e0490905c7c284cbb43a8c632c4893432aebb9013884/contract';
import endContract from '../../snapshots/245e20787a9d0e785fb8e0490905c7c284cbb43a8c632c4893432aebb9013884/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a874bca5a22ad5cb701524e09a1e39630c7729b8ee4f29cdcd7572f0771ff804/contract';
import startContract from '../../snapshots/a874bca5a22ad5cb701524e09a1e39630c7729b8ee4f29cdcd7572f0771ff804/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'DurableJob',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('operation', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('queue', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('recordId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('runAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'DurableJob',
        index: 'DurableJob_status_runAt_idx_97459e4a',
        columns: ['status', 'runAt'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
