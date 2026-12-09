#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1f7a6fcc987e010733a26b6072eb4808f84216e4dec2a0bdebc72a457391c433/contract';
import endContract from '../../snapshots/1f7a6fcc987e010733a26b6072eb4808f84216e4dec2a0bdebc72a457391c433/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/dce71572372e7bbed7288eb98edd29c472f7a2884acaa276b95a9073315a78fc/contract';
import startContract from '../../snapshots/dce71572372e7bbed7288eb98edd29c472f7a2884acaa276b95a9073315a78fc/contract.json' with { type: 'json' };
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
        table: 'Generation',
        columns: [
          col('brandId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('completedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('currentStage', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('error', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('jobId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('postId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('progress', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('resultPost', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('scope', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('stages', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('startedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Generation',
        constraint: 'Generation_jobId_key',
        columns: ['jobId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Generation',
        index: 'Generation_brandId_id_idx_34e8c11b',
        columns: ['brandId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Generation',
        index: 'Generation_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Generation',
        index: 'Generation_postId_idx_a7a72715',
        columns: ['postId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Generation',
        foreignKey: {
          name: 'Generation_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Generation',
        foreignKey: {
          name: 'Generation_postId_fkey',
          columns: ['postId'],
          references: { schema: 'public', table: 'Post', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
