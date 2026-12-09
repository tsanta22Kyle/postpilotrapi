#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/11b5005018cd1eba7a5b41cb06fa4951c4aa894c2e4d9909f4556a878da5fe7b/contract';
import startContract from '../../snapshots/11b5005018cd1eba7a5b41cb06fa4951c4aa894c2e4d9909f4556a878da5fe7b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a874bca5a22ad5cb701524e09a1e39630c7729b8ee4f29cdcd7572f0771ff804/contract';
import endContract from '../../snapshots/a874bca5a22ad5cb701524e09a1e39630c7729b8ee4f29cdcd7572f0771ff804/contract.json' with { type: 'json' };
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
        table: 'Campaign',
        columns: [
          col('brandId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('brief', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('endDate', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('name', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('objective', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('platforms', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('postsTarget', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('startDate', 'date', {
            codecRef: { codecId: 'pg/date-string@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('DRAFT'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('targetAudience', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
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
        table: 'Campaign',
        index: 'Campaign_brandId_id_idx_34e8c11b',
        columns: ['brandId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Campaign',
        index: 'Campaign_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Campaign',
        foreignKey: {
          name: 'Campaign_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
