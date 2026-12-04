#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/26b86b585fc9b230a7bec95484036cf98eb5a0023c5da6f2f1bdd3d12594c8b4/contract';
import endContract from '../../snapshots/26b86b585fc9b230a7bec95484036cf98eb5a0023c5da6f2f1bdd3d12594c8b4/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9b020c18a28140dfaf5501c3bcc97963241fedb57ac6dc6b950e94c67e775eb2/contract';
import startContract from '../../snapshots/9b020c18a28140dfaf5501c3bcc97963241fedb57ac6dc6b950e94c67e775eb2/contract.json' with { type: 'json' };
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
        table: 'Planning',
        columns: [
          col('approvedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('campaignId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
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
          col('items', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('DRAFT'),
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
      this.addColumn({
        schema: 'public',
        table: 'Post',
        column: col('planningId', 'uuid', {
          codecRef: { codecId: 'pg/uuid@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Planning',
        constraint: 'Planning_campaignId_key',
        columns: ['campaignId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Post',
        index: 'Post_planningId_idx_43ec8f71',
        columns: ['planningId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Planning',
        foreignKey: {
          name: 'Planning_campaignId_fkey',
          columns: ['campaignId'],
          references: { schema: 'public', table: 'Campaign', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Post',
        foreignKey: {
          name: 'Post_planningId_fkey',
          columns: ['planningId'],
          references: { schema: 'public', table: 'Planning', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
