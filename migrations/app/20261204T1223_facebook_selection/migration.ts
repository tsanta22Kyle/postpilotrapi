#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1ac5b47054c084d5364f718c57ac1c35f81ac85b86a0fe798a8ea305e95a6cb6/contract';
import startContract from '../../snapshots/1ac5b47054c084d5364f718c57ac1c35f81ac85b86a0fe798a8ea305e95a6cb6/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/839168ba1491e509cb19686c24d0426888850c56e30293253eb0055785b258a0/contract';
import endContract from '../../snapshots/839168ba1491e509cb19686c24d0426888850c56e30293253eb0055785b258a0/contract.json' with { type: 'json' };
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
        table: 'SocialPageSelection',
        columns: [
          col('brandId', 'uuid', {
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
          col('expiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('permissions', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('selectionHash', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subject', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('tokenEncrypted', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('usedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
        ],
        constraints: [primaryKey(['selectionHash'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SocialPageSelection',
        index: 'SocialPageSelection_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SocialPageSelection',
        index: 'SocialPageSelection_expiresAt_idx_6b6b8c10',
        columns: ['expiresAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SocialPageSelection',
        foreignKey: {
          name: 'SocialPageSelection_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
