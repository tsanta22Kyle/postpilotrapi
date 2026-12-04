#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/839168ba1491e509cb19686c24d0426888850c56e30293253eb0055785b258a0/contract';
import startContract from '../../snapshots/839168ba1491e509cb19686c24d0426888850c56e30293253eb0055785b258a0/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9b020c18a28140dfaf5501c3bcc97963241fedb57ac6dc6b950e94c67e775eb2/contract';
import endContract from '../../snapshots/9b020c18a28140dfaf5501c3bcc97963241fedb57ac6dc6b950e94c67e775eb2/contract.json' with { type: 'json' };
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
        table: 'DesignDocument',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('currentVersion', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('postId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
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
      this.createTable({
        schema: 'public',
        table: 'DesignVersion',
        columns: [
          col('background', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('documentId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('height', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('layers', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('version', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('width', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'DesignDocument',
        constraint: 'DesignDocument_postId_key',
        columns: ['postId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'DesignVersion',
        constraint: 'DesignVersion_documentId_version_key',
        columns: ['documentId', 'version'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'DesignVersion',
        index: 'DesignVersion_documentId_idx_825ef746',
        columns: ['documentId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'DesignDocument',
        foreignKey: {
          name: 'DesignDocument_postId_fkey',
          columns: ['postId'],
          references: { schema: 'public', table: 'Post', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'DesignVersion',
        foreignKey: {
          name: 'DesignVersion_documentId_fkey',
          columns: ['documentId'],
          references: {
            schema: 'public',
            table: 'DesignDocument',
            columns: ['id'],
          },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
