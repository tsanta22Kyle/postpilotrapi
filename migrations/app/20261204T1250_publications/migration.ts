#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/26b86b585fc9b230a7bec95484036cf98eb5a0023c5da6f2f1bdd3d12594c8b4/contract';
import startContract from '../../snapshots/26b86b585fc9b230a7bec95484036cf98eb5a0023c5da6f2f1bdd3d12594c8b4/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/860679b29a16872ee3622f553d20cd112194c6ec0663e44a1899526ca66f143c/contract';
import endContract from '../../snapshots/860679b29a16872ee3622f553d20cd112194c6ec0663e44a1899526ca66f143c/contract.json' with { type: 'json' };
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
        table: 'Publication',
        columns: [
          col('captionOverride', 'text', {
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('destinationOptions', 'json', {
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('effectStartedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('errorCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('jobId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('permalink', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('postId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('providerPostId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('publishedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('retryOfPublicationId', 'uuid', {
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('scheduledAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('socialAccountId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('SCHEDULED'),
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
      this.addUnique({
        schema: 'public',
        table: 'Publication',
        constraint: 'Publication_jobId_key',
        columns: ['jobId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Publication',
        index: 'Publication_postId_id_idx_ddc6fd3a',
        columns: ['postId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Publication',
        index: 'Publication_postId_idx_a7a72715',
        columns: ['postId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Publication',
        index: 'Publication_socialAccountId_id_idx_cbeaf53b',
        columns: ['socialAccountId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Publication',
        index: 'Publication_socialAccountId_idx_a01ecfb2',
        columns: ['socialAccountId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Publication',
        index: 'Publication_status_scheduledAt_idx_62252894',
        columns: ['status', 'scheduledAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Publication',
        foreignKey: {
          name: 'Publication_postId_fkey',
          columns: ['postId'],
          references: { schema: 'public', table: 'Post', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Publication',
        foreignKey: {
          name: 'Publication_socialAccountId_fkey',
          columns: ['socialAccountId'],
          references: {
            schema: 'public',
            table: 'SocialAccount',
            columns: ['id'],
          },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
