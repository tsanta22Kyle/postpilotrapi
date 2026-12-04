#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1ac5b47054c084d5364f718c57ac1c35f81ac85b86a0fe798a8ea305e95a6cb6/contract';
import endContract from '../../snapshots/1ac5b47054c084d5364f718c57ac1c35f81ac85b86a0fe798a8ea305e95a6cb6/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/fa2ee3896ece56d81af71ddaca21fb3d902628bb1b2db6c9268f5a0a972dec20/contract';
import startContract from '../../snapshots/fa2ee3896ece56d81af71ddaca21fb3d902628bb1b2db6c9268f5a0a972dec20/contract.json' with { type: 'json' };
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
        table: 'Post',
        columns: [
          col('angle', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('brandId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('brief', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('callToAction', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('campaignId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('caption', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('contentType', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
          col('format', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('hashtags', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('objective', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('plannedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('platforms', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('postType', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('DRAFT'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('topic', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'PostAsset',
        columns: [
          col('assetId', 'uuid', {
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
          col('postId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('role', 'text', {
            notNull: true,
            default: lit('REFERENCE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('sortOrder', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PostAsset',
        constraint: 'PostAsset_postId_assetId_role_key',
        columns: ['postId', 'assetId', 'role'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Post',
        index: 'Post_brandId_id_idx_34e8c11b',
        columns: ['brandId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Post',
        index: 'Post_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Post',
        index: 'Post_brandId_plannedAt_idx_52f4cc0c',
        columns: ['brandId', 'plannedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Post',
        index: 'Post_campaignId_idx_3aacd648',
        columns: ['campaignId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PostAsset',
        index: 'PostAsset_assetId_idx_4ebe630a',
        columns: ['assetId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PostAsset',
        index: 'PostAsset_postId_idx_a7a72715',
        columns: ['postId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Post',
        foreignKey: {
          name: 'Post_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Post',
        foreignKey: {
          name: 'Post_campaignId_fkey',
          columns: ['campaignId'],
          references: { schema: 'public', table: 'Campaign', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PostAsset',
        foreignKey: {
          name: 'PostAsset_postId_fkey',
          columns: ['postId'],
          references: { schema: 'public', table: 'Post', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PostAsset',
        foreignKey: {
          name: 'PostAsset_assetId_fkey',
          columns: ['assetId'],
          references: { schema: 'public', table: 'Asset', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
