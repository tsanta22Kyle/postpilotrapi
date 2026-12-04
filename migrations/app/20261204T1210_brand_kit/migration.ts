#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1f3a70f36fb1ac2af3ab70033795c7df4d74b129792244d561cf99bfb55251ed/contract';
import startContract from '../../snapshots/1f3a70f36fb1ac2af3ab70033795c7df4d74b129792244d561cf99bfb55251ed/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/fa2ee3896ece56d81af71ddaca21fb3d902628bb1b2db6c9268f5a0a972dec20/contract';
import endContract from '../../snapshots/fa2ee3896ece56d81af71ddaca21fb3d902628bb1b2db6c9268f5a0a972dec20/contract.json' with { type: 'json' };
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
        table: 'BrandKit',
        columns: [
          col('brandId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('colors', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('fonts', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('logoAssetId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('visualGuidelines', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
        ],
        constraints: [primaryKey(['brandId'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'BrandKit',
        index: 'BrandKit_logoAssetId_idx_13c5706b',
        columns: ['logoAssetId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'BrandKit',
        foreignKey: {
          name: 'BrandKit_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'BrandKit',
        foreignKey: {
          name: 'BrandKit_logoAssetId_fkey',
          columns: ['logoAssetId'],
          references: { schema: 'public', table: 'Asset', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
