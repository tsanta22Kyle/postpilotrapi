#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/245e20787a9d0e785fb8e0490905c7c284cbb43a8c632c4893432aebb9013884/contract';
import startContract from '../../snapshots/245e20787a9d0e785fb8e0490905c7c284cbb43a8c632c4893432aebb9013884/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/74c73ec53d9ff1f18fe9c89754b9ae72811272dafbd72de58adfb94713374627/contract';
import endContract from '../../snapshots/74c73ec53d9ff1f18fe9c89754b9ae72811272dafbd72de58adfb94713374627/contract.json' with { type: 'json' };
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
        table: 'SocialAccount',
        columns: [
          col('accountHandle', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('avatarUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
          col('displayName', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('expiresAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('permissions', 'json', {
            notNull: true,
            codecRef: { codecId: 'pg/json@1' },
          }),
          col('platform', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('providerAccountId', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('refreshEncrypted', 'text', {
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('CONNECTED'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tokenEncrypted', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'SocialOAuthState',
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
          col('platform', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('redirectUri', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('stateHash', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subject', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('usedAt', 'timestamptz(3)', {
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('verifierEncrypted', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['stateHash'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SocialAccount',
        constraint: 'SocialAccount_brandId_platform_providerAccountId_key',
        columns: ['brandId', 'platform', 'providerAccountId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SocialAccount',
        index: 'SocialAccount_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SocialOAuthState',
        index: 'SocialOAuthState_brandId_idx_02e95397',
        columns: ['brandId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SocialOAuthState',
        index: 'SocialOAuthState_expiresAt_idx_6b6b8c10',
        columns: ['expiresAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SocialAccount',
        foreignKey: {
          name: 'SocialAccount_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SocialOAuthState',
        foreignKey: {
          name: 'SocialOAuthState_brandId_fkey',
          columns: ['brandId'],
          references: { schema: 'public', table: 'Brand', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
