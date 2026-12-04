#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/74c73ec53d9ff1f18fe9c89754b9ae72811272dafbd72de58adfb94713374627/contract';
import startContract from '../../snapshots/74c73ec53d9ff1f18fe9c89754b9ae72811272dafbd72de58adfb94713374627/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a36ba0f64458380b4988436edb3e77121af544851ffb34ca3078915fc8ed9a47/contract';
import endContract from '../../snapshots/a36ba0f64458380b4988436edb3e77121af544851ffb34ca3078915fc8ed9a47/contract.json' with { type: 'json' };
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
        table: 'Asset',
        columns: [
          col('brandId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('cleanupJobId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('cleanupRunAt', 'timestamptz(3)', {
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
          col('deletedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('filename', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('height', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('mimeType', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('originalVersionId', 'text', {
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('processingError', 'text', {
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('processingJobId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('processingRunAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('sizeBytes', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('UPLOADING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tags', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('type', 'text', {
            notNull: true,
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
          col('uploadExpiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('width', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'AssetVariant',
        columns: [
          col('assetId', 'uuid', {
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
          col('mimeType', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('sizeBytes', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('variant', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('versionId', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('width', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'DurableJob',
        column: col('attemptCount', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'DurableJob',
        column: col('errorCode', 'text', {
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'DurableJob',
        column: col('fence', 'int8', {
          notNull: true,
          default: lit('0'),
          codecRef: { codecId: 'pg/int8@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'DurableJob',
        column: col('leaseExpiresAt', 'timestamptz(3)', {
          codecRef: {
            codecId: 'pg/timestamptz-date@1',
            typeParams: { precision: 3 },
          },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'DurableJob',
        column: col('leaseToken', 'uuid', {
          codecRef: { codecId: 'pg/uuid@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'AssetVariant',
        constraint: 'AssetVariant_assetId_variant_key',
        columns: ['assetId', 'variant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Asset',
        index: 'Asset_brandId_id_idx_34e8c11b',
        columns: ['brandId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Asset',
        index: 'Asset_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AssetVariant',
        index: 'AssetVariant_assetId_idx_4ebe630a',
        columns: ['assetId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Asset',
        foreignKey: {
          name: 'Asset_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'AssetVariant',
        foreignKey: {
          name: 'AssetVariant_assetId_fkey',
          columns: ['assetId'],
          references: { schema: 'public', table: 'Asset', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
