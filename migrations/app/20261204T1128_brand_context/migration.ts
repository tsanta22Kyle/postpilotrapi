#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/11b5005018cd1eba7a5b41cb06fa4951c4aa894c2e4d9909f4556a878da5fe7b/contract';
import endContract from '../../snapshots/11b5005018cd1eba7a5b41cb06fa4951c4aa894c2e4d9909f4556a878da5fe7b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f2b5ba0664d0607752c8de41636e104051962416c8b928a421293e8f5e25f523/contract';
import startContract from '../../snapshots/f2b5ba0664d0607752c8de41636e104051962416c8b928a421293e8f5e25f523/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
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
        table: 'BrandContext',
        columns: [
          col('audience', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('avoidedTopics', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('brandId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('businessSummary', 'text', {
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('competitors', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('keyMessages', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('objectives', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('products', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('services', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('sourceNotes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('toneOfVoice', 'json', {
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
        constraints: [primaryKey(['brandId'])],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'BrandContext',
        foreignKey: {
          name: 'BrandContext_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
