import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type { PlannedItemInput } from './planning-input.js';

type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type StoredItem = PlannedItemInput & { id: string };
@Injectable()
export class PlanningRepository {
  constructor(private readonly database: DatabaseService) {}
  findCampaignBrandId(id: string) {
    return this.database.db.orm.public.Campaign.where({ id })
      .select('brandId')
      .first();
  }
  lockCampaign(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId })
      .forNoKeyUpdate()
      .first();
  }
  find(tx: Transaction, campaignId: string) {
    return tx.orm.public.Planning.where({ campaignId }).first();
  }
  lock(tx: Transaction, campaignId: string) {
    return tx.orm.public.Planning.where({ campaignId })
      .forNoKeyUpdate()
      .first();
  }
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
  updateCampaignStatus(tx: Transaction, id: string, status: string, now: Date) {
    return tx.orm.public.Campaign.where({ id }).update({
      status,
      updatedAt: now,
    });
  }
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
  approve(tx: Transaction, id: string, now: Date) {
    return tx.orm.public.Planning.where({ id }).update({
      status: 'APPROVED',
      approvedAt: now,
      updatedAt: now,
    });
  }
}
