import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { BrandInput } from './brand-input.js';

export type Transaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];

@Injectable()
export class BrandsRepository {
  constructor(private readonly database: DatabaseService) {}
  transaction<T>(operation: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.db.transaction(operation);
  }
  findActiveActorForUpdate(tx: Transaction, subject: string) {
    return tx.orm.public.BusinessUser.where({ subject, deleted: false })
      .forNoKeyUpdate()
      .first();
  }
  findMembershipForShare(tx: Transaction, brandId: string, userId: string) {
    return tx.orm.public.BrandMembership.where({
      brandId,
      userId,
      revokedAt: null,
    })
      .forShare()
      .first();
  }
  findBrandForUpdate(tx: Transaction, id: string) {
    return tx.orm.public.Brand.where({ id, archivedAt: null })
      .forNoKeyUpdate()
      .first();
  }
  create(tx: Transaction, input: BrandInput & { name: string }) {
    return tx.orm.public.Brand.create({
      name: input.name,
      description: input.description ?? null,
      websiteUrl: input.websiteUrl ?? null,
      industry: input.industry ?? null,
      defaultLanguage: input.defaultLanguage ?? 'fr',
    });
  }
  createOwner(tx: Transaction, brandId: string, userId: string) {
    return tx.orm.public.BrandMembership.create({
      brandId,
      userId,
      role: 'OWNER',
      revokedAt: null,
    });
  }
  listMemberships(tx: Transaction, userId: string) {
    return tx.orm.public.BrandMembership.where({
      userId,
      role: 'OWNER',
      revokedAt: null,
    })
      .forShare()
      .all();
  }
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
  update(tx: Transaction, id: string, input: BrandInput) {
    return tx.orm.public.Brand.where({ id, archivedAt: null }).update({
      ...input,
      updatedAt: new Date(),
    });
  }
  archive(tx: Transaction, id: string) {
    return tx.orm.public.Brand.where({ id, archivedAt: null }).update({
      archivedAt: new Date(),
      updatedAt: new Date(),
    });
  }
}
