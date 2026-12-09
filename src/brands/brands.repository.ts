import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { BrandInput } from './brand-input.js';

export type Transaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];

/** Persist brands and memberships using caller-owned transactions. */
@Injectable()
export class BrandsRepository {
  constructor(private readonly database: DatabaseService) {}
  /** Execute a brand operation within a database transaction. */
  transaction<T>(operation: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.db.transaction(operation);
  }
  /** Lock the active user while an authorization decision is made. */
  findActiveActorForUpdate(tx: Transaction, subject: string) {
    return tx.orm.public.BusinessUser.where({ subject, deleted: false })
      .forNoKeyUpdate()
      .first();
  }
  /** Read and share-lock an active brand membership. */
  findMembershipForShare(tx: Transaction, brandId: string, userId: string) {
    return tx.orm.public.BrandMembership.where({
      brandId,
      userId,
      revokedAt: null,
    })
      .forShare()
      .first();
  }
  /** Lock an active brand for an authorized operation. */
  findBrandForUpdate(tx: Transaction, id: string) {
    return tx.orm.public.Brand.where({ id, archivedAt: null })
      .forNoKeyUpdate()
      .first();
  }
  /** Insert a brand with defaults for omitted fields. */
  create(tx: Transaction, input: BrandInput & { name: string }) {
    return tx.orm.public.Brand.create({
      name: input.name,
      description: input.description ?? null,
      websiteUrl: input.websiteUrl ?? null,
      industry: input.industry ?? null,
      defaultLanguage: input.defaultLanguage ?? 'fr',
    });
  }
  /** Create the initial owner membership for a brand. */
  createOwner(tx: Transaction, brandId: string, userId: string) {
    return tx.orm.public.BrandMembership.create({
      brandId,
      userId,
      role: 'OWNER',
      revokedAt: null,
    });
  }
  /** Share-lock active owner memberships for a user. */
  listMemberships(tx: Transaction, userId: string) {
    return tx.orm.public.BrandMembership.where({
      userId,
      role: 'OWNER',
      revokedAt: null,
    })
      .forShare()
      .all();
  }
  /** Fetch one extra active brand for cursor pagination. */
  listBrands(
    tx: Transaction,
    allowedIds: string[] | undefined,
    cursor: string | undefined,
    limit: number,
  ) {
    let query = tx.orm.public.Brand.where({ archivedAt: null });
    if (allowedIds) query = query.where((b) => b.id.in(allowedIds));
    if (cursor) query = query.where((b) => b.id.gt(cursor));
    return query
      .orderBy((b) => b.id.asc())
      .limit(limit + 1)
      .all();
  }
  /** Update an active brand and its modification timestamp. */
  update(tx: Transaction, id: string, input: BrandInput) {
    return tx.orm.public.Brand.where({ id, archivedAt: null }).update({
      ...input,
      updatedAt: new Date(),
    });
  }
  /** Mark an active brand as archived. */
  archive(tx: Transaction, id: string) {
    return tx.orm.public.Brand.where({ id, archivedAt: null }).update({
      archivedAt: new Date(),
      updatedAt: new Date(),
    });
  }
}
