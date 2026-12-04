#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/b2d1b27857549261e30c2130ffe05d7a35c156171625464d46ef443ae0a0d0c8/contract';
import startContract from '../../snapshots/b2d1b27857549261e30c2130ffe05d7a35c156171625464d46ef443ae0a0d0c8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/dfd56691ee4e5c3738cede2b844862ae8218432244c3b7d97024fc6d414ba966/contract';
import endContract from '../../snapshots/dfd56691ee4e5c3738cede2b844862ae8218432244c3b7d97024fc6d414ba966/contract.json' with { type: 'json' };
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
        table: 'BusinessUser',
        columns: [
          col('avatarUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: {
              codecId: 'pg/timestamptz-date@1',
              typeParams: { precision: 3 },
            },
          }),
          col('deleted', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('displayName', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('email', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('eventVersion', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('locale', 'text', {
            notNull: true,
            default: lit('fr-FR'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('role', 'text', {
            notNull: true,
            default: lit('USER'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subject', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('timezone', 'text', {
            notNull: true,
            default: lit('Indian/Antananarivo'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'IdentityEvent',
        columns: [
          col('id', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('receivedAt', 'timestamptz(3)', {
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
        table: 'BusinessUser',
        constraint: 'BusinessUser_subject_key',
        columns: ['subject'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
