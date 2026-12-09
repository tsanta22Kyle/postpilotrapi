import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BrandsRepository, type Transaction } from './brands.repository.js';
import { isUuid, type BrandInput } from './brand-input.js';
export type { Transaction } from './brands.repository.js';

type BrandRecord = {
  id: string;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  industry: string | null;
  defaultLanguage: string;
  createdAt: Date;
  updatedAt: Date;
};

/** Authorize and manage brand operations within database transactions. */
@Injectable()
export class BrandsService {
  constructor(private readonly repository: BrandsRepository) {}

  /** Lock the active business user and reject unknown accounts. */
  private async actor(tx: Transaction, subject: string) {
    const user = await this.repository.findActiveActorForUpdate(tx, subject);
    if (!user || !['USER', 'ADMIN'].includes(user.role))
      throw new NotFoundException('Account not found');
    return user;
  }
  /** Lock an active brand after checking owner or administrator access. */
  private async accessible(tx: Transaction, subject: string, id: string) {
    if (!isUuid(id)) throw new BadRequestException('Invalid brand ID');
    const user = await this.actor(tx, subject);
    const membership = await this.repository.findMembershipForShare(
      tx,
      id,
      user.id,
    );
    if (membership?.role !== 'OWNER' && user.role !== 'ADMIN')
      throw new NotFoundException('Brand not found');
    const brand = await this.repository.findBrandForUpdate(tx, id);
    if (!brand) throw new NotFoundException('Brand not found');
    return { brand, membership };
  }
  /** Run an operation while holding brand authorization and transaction locks. */
  // Preserve rejected-promise behavior for synchronous failures. skipcq: JS-0116
  async withAccess<T>(
    subject: string,
    id: string,
    operation: (
      tx: Transaction,
      brand: Awaited<ReturnType<BrandsService['accessible']>>['brand'],
    ) => Promise<T>,
  ): Promise<T> {
    return this.repository.transaction(async (tx) => {
      const { brand } = await this.accessible(tx, subject, id);
      return operation(tx, brand);
    });
  }
  /** Map a persistence record to the public brand representation. */
  private map(brand: BrandRecord, role?: string) {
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

  /** Build pagination metadata and attach the user's role to each brand. */
  private mapPage(
    brands: BrandRecord[],
    roles: ReadonlyMap<string, string>,
    limit: number,
  ) {
    const hasMore = brands.length > limit;
    const page = brands.slice(0, limit);
    return {
      data: page.map((brand) => this.map(brand, roles.get(brand.id))),
      page: {
        hasMore,
        nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
      },
    };
  }
  /** Create a brand and its owner membership atomically. */
  // Preserve rejected-promise behavior for synchronous failures. skipcq: JS-0116
  async create(subject: string, input: BrandInput) {
    if (input.name === undefined)
      throw new BadRequestException('Invalid brand name');
    const validatedInput = { ...input, name: input.name };
    return this.repository.transaction(async (tx) => {
      const user = await this.actor(tx, subject);
      const brand = await this.repository.create(tx, validatedInput);
      await this.repository.createOwner(tx, brand.id, user.id);
      return this.map(brand, 'OWNER');
    });
  }
  /** List active brands visible to the user with cursor pagination. */
  // Preserve rejected-promise behavior for synchronous failures. skipcq: JS-0116
  async list(subject: string, cursor: string | undefined, limit: number) {
    return this.repository.transaction(async (tx) => {
      const user = await this.actor(tx, subject);
      const memberships = await this.repository.listMemberships(tx, user.id);
      const roles = new Map(
        memberships.map((membership) => [membership.brandId, membership.role]),
      );
      if (user.role !== 'ADMIN' && !roles.size)
        return { data: [], page: { hasMore: false, nextCursor: null } };
      const brands = await this.repository.listBrands(
        tx,
        user.role !== 'ADMIN' ? [...roles.keys()] : undefined,
        cursor,
        limit,
      );
      return this.mapPage(brands, roles, limit);
    });
  }
  /** Return an authorized active brand and its membership role. */
  // Preserve rejected-promise behavior for synchronous failures. skipcq: JS-0116
  async get(subject: string, id: string) {
    return this.repository.transaction(async (tx) => {
      const { brand, membership } = await this.accessible(tx, subject, id);
      return this.map(brand, membership?.role);
    });
  }
  /** Update an authorized active brand. */
  // Preserve rejected-promise behavior for synchronous failures. skipcq: JS-0116
  async update(subject: string, id: string, input: BrandInput) {
    return this.repository.transaction(async (tx) => {
      const { membership } = await this.accessible(tx, subject, id);
      const brand = await this.repository.update(tx, id, input);
      if (!brand) throw new NotFoundException('Brand not found');
      return this.map(brand, membership?.role);
    });
  }
  /** Archive a brand after checking access. */
  // Preserve rejected-promise behavior for synchronous failures. skipcq: JS-0116
  async archive(subject: string, id: string) {
    return this.repository.transaction(async (tx) => {
      await this.accessible(tx, subject, id);
      const brand = await this.repository.archive(tx, id);
      if (!brand) throw new NotFoundException('Brand not found');
    });
  }
}
