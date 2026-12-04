#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/030abf55dc5f144f2d95227283ec968824035269175aa81ddae04a5e227abdd0/contract';
import endContract from '../../snapshots/030abf55dc5f144f2d95227283ec968824035269175aa81ddae04a5e227abdd0/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/dfd56691ee4e5c3738cede2b844862ae8218432244c3b7d97024fc6d414ba966/contract';
import startContract from '../../snapshots/dfd56691ee4e5c3738cede2b844862ae8218432244c3b7d97024fc6d414ba966/contract.json' with { type: 'json' };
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
        table: 'Brand',
        columns: [
          col('archivedAt', 'timestamptz(3)', {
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
          col('defaultLanguage', 'text', {
            notNull: true,
            default: lit('fr'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('industry', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', {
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
          col('websiteUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'BrandMembership',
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
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('revokedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('role', 'text', {
            notNull: true,
            default: lit('OWNER'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('userId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'BrandMembership',
        constraint: 'BrandMembership_brandId_userId_key',
        columns: ['brandId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'BrandMembership',
        index: 'BrandMembership_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'BrandMembership',
        index: 'BrandMembership_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'BrandMembership',
        foreignKey: {
          name: 'BrandMembership_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'BrandMembership',
        foreignKey: {
          name: 'BrandMembership_userId_fkey',
          columns: ['userId'],
          references: {
            schema: 'public',
            table: 'BusinessUser',
            columns: ['id'],
          },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
