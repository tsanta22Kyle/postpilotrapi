import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import {
  statuses,
  validateDateRange,
  type CampaignInput,
} from './campaign-input.js';

@Injectable()
export class CampaignsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly brands: BrandsService,
  ) {}
  private async locate(id: string): Promise<string> {
    if (!isUuid(id)) throw new BadRequestException('Invalid campaign ID');
    const campaign = await this.database.db.orm.public.Campaign.where({ id })
      .select('brandId')
      .first();
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign.brandId;
  }
  private async withCampaign<T>(
    subject: string,
    id: string,
    operation: (tx: Transaction, brandId: string) => Promise<T>,
  ): Promise<T> {
    const brandId = await this.locate(id);
    try {
      return await this.brands.withAccess(subject, brandId, (tx) =>
        operation(tx, brandId),
      );
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Campaign not found');
      throw error;
    }
  }
  private map(campaign: {
    id: string;
    brandId: string;
    name: string;
    objective: string;
    brief: string | null;
    targetAudience: unknown;
    platforms: unknown;
    startDate: string | null;
    endDate: string | null;
    postsTarget: number | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: campaign.id,
      brandId: campaign.brandId,
      name: campaign.name,
      objective: campaign.objective,
      ...(campaign.brief !== null ? { brief: campaign.brief } : {}),
      targetAudience: campaign.targetAudience,
      platforms: campaign.platforms,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      postsTarget: campaign.postsTarget,
      status: campaign.status,
      createdAt: campaign.createdAt,
      updatedAt: campaign.updatedAt,
    };
  }
  async create(subject: string, input: CampaignInput) {
    return this.brands.withAccess(subject, input.brandId!, async (tx) => {
      const campaign = await tx.orm.public.Campaign.create({
        brandId: input.brandId!,
        name: input.name!,
        objective: input.objective!,
        brief: input.brief ?? null,
        targetAudience: input.targetAudience ?? [],
        platforms: input.platforms!,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        postsTarget: input.postsTarget ?? null,
        status: 'DRAFT',
      });
      return this.map(campaign);
    });
  }
  async list(
    subject: string,
    brandId: string,
    status: unknown,
    cursor: string | undefined,
    limit: number,
  ) {
    if (
      status !== undefined &&
      (typeof status !== 'string' ||
        !statuses.includes(status as (typeof statuses)[number]))
    )
      throw new BadRequestException('Invalid campaign status');
    return this.brands.withAccess(subject, brandId, async (tx) => {
      let query = tx.orm.public.Campaign.where({ brandId });
      if (status) query = query.where({ status: status as string });
      else query = query.where((c) => c.status.neq('ARCHIVED'));
      if (cursor) query = query.where((c) => c.id.gt(cursor));
      const items = await query
        .orderBy((c) => c.id.asc())
        .limit(limit + 1)
        .all();
      const hasMore = items.length > limit;
      const page = items.slice(0, limit);
      return {
        data: page.map((item) => this.map(item)),
        page: { hasMore, nextCursor: hasMore ? page.at(-1)!.id : null },
      };
    });
  }
  async get(subject: string, id: string) {
    return this.withCampaign(subject, id, async (tx, brandId) => {
      const campaign = await tx.orm.public.Campaign.where({
        id,
        brandId,
      }).first();
      if (!campaign) throw new NotFoundException('Campaign not found');
      return this.map(campaign);
    });
  }
  async update(subject: string, id: string, input: CampaignInput) {
    if (input.brandId !== undefined)
      throw new BadRequestException('Campaign brand cannot be changed');
    return this.withCampaign(subject, id, async (tx, brandId) => {
      const current = await tx.orm.public.Campaign.where({ id, brandId })
        .forNoKeyUpdate()
        .first();
      if (!current) throw new NotFoundException('Campaign not found');
      if (current.status === 'ARCHIVED')
        throw new ConflictException('Archived campaigns cannot be modified');
      validateDateRange(
        input.startDate === undefined ? current.startDate : input.startDate,
        input.endDate === undefined ? current.endDate : input.endDate,
      );
      const updated = await tx.orm.public.Campaign.where({
        id,
        brandId,
      }).update({ ...input, updatedAt: new Date() });
      if (!updated) throw new NotFoundException('Campaign not found');
      return this.map(updated);
    });
  }
  async archive(subject: string, id: string) {
    return this.withCampaign(subject, id, async (tx, brandId) => {
      const current = await tx.orm.public.Campaign.where({ id, brandId })
        .forNoKeyUpdate()
        .first();
      if (!current) throw new NotFoundException('Campaign not found');
      if (current.status === 'ARCHIVED')
        throw new ConflictException('Campaign already archived');
      await tx.orm.public.Campaign.where({ id, brandId }).update({
        status: 'ARCHIVED',
        updatedAt: new Date(),
      });
    });
  }
}
