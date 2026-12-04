import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import { isUuid, type BrandInput } from './brand-input.js';
export type Transaction = Parameters<
  Parameters<DatabaseService['db']['transaction']>[0]
>[0];

@Injectable()
export class BrandsService {
  constructor(private readonly database: DatabaseService) {}

  private async actor(tx: Transaction, subject: string) {
    const user = await tx.orm.public.BusinessUser.where({
      subject,
      deleted: false,
    })
      .forNoKeyUpdate()
      .first();
    if (!user || !['USER', 'ADMIN'].includes(user.role))
      throw new NotFoundException('Account not found');
    return user;
  }
  private async accessible(tx: Transaction, subject: string, id: string) {
    if (!isUuid(id)) throw new BadRequestException('Invalid brand ID');
    const user = await this.actor(tx, subject);
    const membership = await tx.orm.public.BrandMembership.where({
      brandId: id,
      userId: user.id,
      revokedAt: null,
    })
      .forShare()
      .first();
    if (membership?.role !== 'OWNER' && user.role !== 'ADMIN')
      throw new NotFoundException('Brand not found');
    const brand = await tx.orm.public.Brand.where({
      id,
      archivedAt: null,
    })
      .forNoKeyUpdate()
      .first();
    if (!brand) throw new NotFoundException('Brand not found');
    return { brand, membership };
  }
  async withAccess<T>(
    subject: string,
    id: string,
    operation: (
      tx: Transaction,
      brand: Awaited<ReturnType<BrandsService['accessible']>>['brand'],
    ) => Promise<T>,
  ): Promise<T> {
    return this.database.db.transaction(async (tx) => {
      const { brand } = await this.accessible(tx, subject, id);
      return operation(tx, brand);
    });
  }
  private map(
    brand: {
      id: string;
      name: string;
      description: string | null;
      websiteUrl: string | null;
      industry: string | null;
      defaultLanguage: string;
      createdAt: Date;
      updatedAt: Date;
    },
    role?: string,
  ) {
    return {
      id: brand.id,
      name: brand.name,
      description: brand.description,
      websiteUrl: brand.websiteUrl,
      industry: brand.industry,
      defaultLanguage: brand.defaultLanguage,
      createdAt: brand.createdAt,
      updatedAt: brand.updatedAt,
      ...(role ? { role } : {}),
    };
  }
  async create(subject: string, input: BrandInput) {
    return this.database.db.transaction(async (tx) => {
      const user = await this.actor(tx, subject);
      const brand = await tx.orm.public.Brand.create({
        name: input.name!,
        description: input.description ?? null,
        websiteUrl: input.websiteUrl ?? null,
        industry: input.industry ?? null,
        defaultLanguage: input.defaultLanguage ?? 'fr',
      });
      await tx.orm.public.BrandMembership.create({
        brandId: brand.id,
        userId: user.id,
        role: 'OWNER',
        revokedAt: null,
      });
      return this.map(brand, 'OWNER');
    });
  }
  async list(subject: string, cursor: string | undefined, limit: number) {
    return this.database.db.transaction(async (tx) => {
      const user = await this.actor(tx, subject);
      const memberships = await tx.orm.public.BrandMembership.where({
        userId: user.id,
        role: 'OWNER',
        revokedAt: null,
      })
        .forShare()
        .all();
      const roles = new Map(memberships.map((m) => [m.brandId, m.role]));
      if (user.role !== 'ADMIN' && !roles.size)
        return { data: [], page: { hasMore: false, nextCursor: null } };
      let query = tx.orm.public.Brand.where({ archivedAt: null });
      if (user.role !== 'ADMIN')
        query = query.where((b) => b.id.in([...roles.keys()]));
      if (cursor) query = query.where((b) => b.id.gt(cursor));
      const brands = await query
        .orderBy((b) => b.id.asc())
        .limit(limit + 1)
        .all();
      const hasMore = brands.length > limit;
      const page = brands.slice(0, limit);
      return {
        data: page.map((brand) => this.map(brand, roles.get(brand.id))),
        page: { hasMore, nextCursor: hasMore ? page.at(-1)!.id : null },
      };
    });
  }
  async get(subject: string, id: string) {
    return this.database.db.transaction(async (tx) => {
      const { brand, membership } = await this.accessible(tx, subject, id);
      return this.map(brand, membership?.role);
    });
  }
  async update(subject: string, id: string, input: BrandInput) {
    return this.database.db.transaction(async (tx) => {
      const { membership } = await this.accessible(tx, subject, id);
      const brand = await tx.orm.public.Brand.where({
        id,
        archivedAt: null,
      }).update({ ...input, updatedAt: new Date() });
      if (!brand) throw new NotFoundException('Brand not found');
      return this.map(brand, membership?.role);
    });
  }
  async archive(subject: string, id: string) {
    return this.database.db.transaction(async (tx) => {
      await this.accessible(tx, subject, id);
      const brand = await tx.orm.public.Brand.where({
        id,
        archivedAt: null,
      }).update({ archivedAt: new Date(), updatedAt: new Date() });
      if (!brand) throw new NotFoundException('Brand not found');
    });
  }
}
