import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isUuid } from '../brands/brand-input.js';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { PlanningRepository } from './planning.repository.js';
import {
  parsePlanningInput,
  type PlannedItemInput,
  type PlanningInput,
} from './planning-input.js';

type StoredItem = PlannedItemInput & { id: string };
type PlanningRecord = {
  id: string;
  campaignId: string;
  status: string;
  items: unknown;
  updatedAt: Date;
};
type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Check that a planning item fits its campaign's platforms and date range. */
function isWithinCampaign(
  item: PlannedItemInput,
  campaign: {
    platforms: unknown;
    startDate: string | null;
    endDate: string | null;
  },
): boolean {
  const day = item.scheduledAt.slice(0, 10);
  return (
    Array.isArray(campaign.platforms) &&
    campaign.platforms.includes(item.platform) &&
    (!campaign.startDate || day >= campaign.startDate) &&
    (!campaign.endDate || day <= campaign.endDate)
  );
}

/** Manage campaign plans and create planned posts under brand authorization. */
@Injectable()
export class PlanningService {
  constructor(
    private readonly repository: PlanningRepository,
    private readonly brands: BrandsService,
  ) {}
  /** Authorize the campaign brand and lock the campaign for an operation. */
  private async withCampaign<T>(
    subject: string,
    campaignId: string,
    operation: (
      tx: Transaction,
      campaign: {
        id: string;
        brandId: string;
        status: string;
        platforms: unknown;
        startDate: string | null;
        endDate: string | null;
      },
    ) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(campaignId))
      throw new BadRequestException('Invalid campaign ID');
    const initial = await this.repository.findCampaignBrandId(campaignId);
    if (!initial) throw new NotFoundException('Campaign not found');
    try {
      return await this.brands.withAccess(
        subject,
        initial.brandId,
        async (tx) => {
          const campaign = await this.repository.lockCampaign(
            tx,
            campaignId,
            initial.brandId,
          );
          if (!campaign) throw new NotFoundException('Campaign not found');
          return operation(tx, campaign);
        },
      );
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Campaign not found');
      throw error;
    }
  }
  /** Validate stored planning items and require their stable identifiers. */
  private items(value: unknown): StoredItem[] {
    const result = parsePlanningInput({ items: value }).items;
    if (result.some((item) => !item.id))
      throw new Error('Invalid stored planning');
    return result as StoredItem[];
  }
  /** Map a stored plan to its API representation. */
  private map(plan: PlanningRecord) {
    return {
      id: plan.id,
      campaignId: plan.campaignId,
      status: plan.status,
      items: this.items(plan.items).map((item) => ({
        ...item,
        ...(plan.status === 'APPROVED' ? { postId: item.id } : {}),
      })),
      updatedAt: plan.updatedAt,
    };
  }
  /** Return an authorized campaign plan. */
  get(subject: string, campaignId: string) {
    return this.withCampaign(subject, campaignId, async (tx) => {
      const plan = await this.repository.find(tx, campaignId);
      if (!plan) throw new NotFoundException('Planning not found');
      return this.map(plan);
    });
  }
  /** Replace an editable plan while preserving existing item identifiers. */
  save(subject: string, campaignId: string, input: PlanningInput) {
    return this.withCampaign(subject, campaignId, async (tx, campaign) => {
      if (!['DRAFT', 'PLANNING', 'PLANNING_READY'].includes(campaign.status))
        throw new ConflictException('Campaign planning cannot be edited');
      const plan = await this.repository.lock(tx, campaignId);
      if (plan && !['DRAFT', 'READY'].includes(plan.status))
        throw new ConflictException('Planning cannot be edited');
      const existingIds = new Set(
        plan ? this.items(plan.items).map((item) => item.id) : [],
      );
      const items: StoredItem[] = input.items.map((item) => {
        if (item.id && !existingIds.has(item.id))
          throw new BadRequestException(
            'Planning item does not belong to this planning',
          );
        if (!isWithinCampaign(item, campaign))
          throw new BadRequestException(
            'Planning item is outside the campaign platforms or dates',
          );
        return { ...item, id: item.id ?? randomUUID() };
      });
      const json = JSON.parse(JSON.stringify(items)) as JsonValue;
      const now = new Date();
      const saved = await this.repository.save(
        tx,
        campaignId,
        plan?.id,
        json,
        now,
      );
      if (!saved) throw new Error('Planning update failed');
      if (campaign.status === 'DRAFT')
        await this.repository.updateCampaignStatus(
          tx,
          campaignId,
          'PLANNING',
          now,
        );
      return this.map(saved);
    });
  }
  /** Approve a plan and create its planned posts atomically. */
  approve(subject: string, campaignId: string) {
    return this.withCampaign(subject, campaignId, async (tx, campaign) => {
      const plan = await this.repository.lock(tx, campaignId);
      if (!plan) throw new NotFoundException('Planning not found');
      if (plan.status === 'APPROVED') return this.map(plan);
      if (
        !['DRAFT', 'READY'].includes(plan.status) ||
        !['DRAFT', 'PLANNING', 'PLANNING_READY'].includes(campaign.status)
      )
        throw new ConflictException('Planning cannot be approved');
      const items = this.items(plan.items);
      if (!items.length)
        throw new ConflictException('Planning must contain at least one item');
      for (const item of items) {
        if (!isWithinCampaign(item, campaign))
          throw new ConflictException(
            'Planning item is outside the campaign platforms or dates',
          );
        await this.repository.createPlannedPost(
          tx,
          campaign.brandId,
          campaignId,
          plan.id,
          item,
        );
      }
      const now = new Date();
      const updated = await this.repository.approve(tx, plan.id, now);
      if (!updated) throw new Error('Planning update failed');
      await this.repository.updateCampaignStatus(
        tx,
        campaignId,
        'APPROVED',
        now,
      );
      return this.map(updated);
    });
  }
}
