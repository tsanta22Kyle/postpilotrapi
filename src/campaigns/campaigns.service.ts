import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CampaignsRepository } from './campaigns.repository.js';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import {
  statuses,
  validateDateRange,
  type CampaignInput,
} from './campaign-input.js';

/** Reject changes to archived campaigns and validate the resulting date range. */
function validateCampaignUpdate(
  current: { status: string; startDate: string | null; endDate: string | null },
  input: CampaignInput,
): void {
  if (current.status === 'ARCHIVED')
    throw new ConflictException('Archived campaigns cannot be modified');
  validateDateRange(
    input.startDate === undefined ? current.startDate : input.startDate,
    input.endDate === undefined ? current.endDate : input.endDate,
  );
}

/** Coordinate campaign operations under brand authorization. */
@Injectable()
export class CampaignsService {
  constructor(
    private readonly repository: CampaignsRepository,
    private readonly brands: BrandsService,
  ) {}
  /** Resolve a campaign brand while hiding invalid or missing campaigns. */
  private async locate(id: string): Promise<string> {
    if (!isUuid(id)) throw new BadRequestException('Invalid campaign ID');
    const campaign = await this.repository.findBrandId(id);
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign.brandId;
  }
  /** Run an operation after resolving and authorizing the campaign brand. */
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
  /** Map a campaign record to its API representation. */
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
  /** Create a draft campaign in an authorized brand. */
  // Keep input validation failures as promise rejections. skipcq: JS-0116
  async create(subject: string, input: CampaignInput) {
    const { brandId, name, objective, platforms } = input;
    if (
      brandId === undefined ||
      name === undefined ||
      objective === undefined ||
      platforms === undefined
    )
      throw new BadRequestException('Invalid campaign');
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const campaign = await this.repository.create(tx, {
        ...input,
        brandId,
        name,
        objective,
        platforms,
      });
      return this.map(campaign);
    });
  }
  /** List authorized campaign records with cursor pagination. */
  // Keep input validation failures as promise rejections. skipcq: JS-0116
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
      const items = await this.repository.list(
        tx,
        brandId,
        status as string | undefined,
        cursor,
        limit,
      );
      const hasMore = items.length > limit;
      const page = items.slice(0, limit);
      return {
        data: page.map((item) => this.map(item)),
        page: {
          hasMore,
          nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
        },
      };
    });
  }
  /** Return a campaign visible to the requesting user. */
  get(subject: string, id: string) {
    return this.withCampaign(subject, id, async (tx, brandId) => {
      const campaign = await this.repository.find(tx, id, brandId);
      if (!campaign) throw new NotFoundException('Campaign not found');
      return this.map(campaign);
    });
  }
  /** Validate and update a non-archived authorized campaign. */
  // Keep input validation failures as promise rejections. skipcq: JS-0116
  async update(subject: string, id: string, input: CampaignInput) {
    if (input.brandId !== undefined)
      throw new BadRequestException('Campaign brand cannot be changed');
    return this.withCampaign(subject, id, async (tx, brandId) => {
      const current = await this.repository.findForUpdate(tx, id, brandId);
      if (!current) throw new NotFoundException('Campaign not found');
      validateCampaignUpdate(current, input);
      const updated = await this.repository.update(tx, id, brandId, input);
      if (!updated) throw new NotFoundException('Campaign not found');
      return this.map(updated);
    });
  }
  /** Archive an authorized campaign that is not already archived. */
  archive(subject: string, id: string) {
    return this.withCampaign(subject, id, async (tx, brandId) => {
      const current = await this.repository.findForUpdate(tx, id, brandId);
      if (!current) throw new NotFoundException('Campaign not found');
      if (current.status === 'ARCHIVED')
        throw new ConflictException('Campaign already archived');
      await this.repository.archive(tx, id, brandId);
    });
  }
}
