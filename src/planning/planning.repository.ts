import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type { PlannedItemInput } from './planning-input.js';

type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type StoredItem = PlannedItemInput & { id: string };
/** Persist campaign plans and their planned posts within caller transactions. */
@Injectable()
export class PlanningRepository {
  constructor(private readonly database: DatabaseService) {}
  /** Resolve the brand used to authorize a campaign plan. */
  findCampaignBrandId(id: string) {
    return this.database.db.orm.public.Campaign.where({ id })
      .select('brandId')
      .first();
  }
  /** Lock a campaign within its authorized brand. */
  lockCampaign(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId })
      .forNoKeyUpdate()
      .first();
  }
  /** Read the plan for a campaign. */
  find(tx: Transaction, campaignId: string) {
    return tx.orm.public.Planning.where({ campaignId }).first();
  }
  /** Lock the campaign plan before changing it. */
  lock(tx: Transaction, campaignId: string) {
    return tx.orm.public.Planning.where({ campaignId })
      .forNoKeyUpdate()
      .first();
  }
  /** Create or replace draft planning items. */
  save(
    tx: Transaction,
    campaignId: string,
    planId: string | undefined,
    items: JsonValue,
    now: Date,
  ) {
    return planId
      ? tx.orm.public.Planning.where({ id: planId }).update({
          status: 'DRAFT',
          items,
          updatedAt: now,
        })
      : tx.orm.public.Planning.create({
          campaignId,
          status: 'DRAFT',
          items,
          updatedAt: now,
        });
  }
  /** Persist a campaign status and modification time. */
  updateCampaignStatus(tx: Transaction, id: string, status: string, now: Date) {
    return tx.orm.public.Campaign.where({ id }).update({
      status,
      updatedAt: now,
    });
  }
  /** Create the planned post corresponding to an approved item. */
  createPlannedPost(
    tx: Transaction,
    brandId: string,
    campaignId: string,
    planningId: string,
    item: StoredItem,
  ) {
    return tx.orm.public.Post.create({
      id: item.id,
      brandId,
      campaignId,
      planningId,
      topic: item.topic,
      angle: item.angle ?? null,
      objective: item.objective,
      contentType: item.contentType ?? null,
      brief: item.notes ?? null,
      platforms: [item.platform],
      postType: null,
      format: null,
      plannedAt: new Date(item.scheduledAt),
      hashtags: [],
      status: 'PLANNED',
    });
  }
  /** Mark the plan approved with its approval timestamp. */
  approve(tx: Transaction, id: string, now: Date) {
    return tx.orm.public.Planning.where({ id }).update({
      status: 'APPROVED',
      approvedAt: now,
      updatedAt: now,
    });
  }
}
