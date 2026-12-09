import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type { CampaignInput } from './campaign-input.js';

@Injectable()
export class CampaignsRepository {
  constructor(private readonly database: DatabaseService) {}
  findBrandId(id: string) {
    return this.database.db.orm.public.Campaign.where({ id })
      .select('brandId')
      .first();
  }
  /** Persist a new draft and supply database defaults for optional fields. */
  create(
    tx: Transaction,
    input: CampaignInput & {
      brandId: string;
      name: string;
      objective: string;
      platforms: string[];
    },
  ) {
    return tx.orm.public.Campaign.create({
      brandId: input.brandId,
      name: input.name,
      objective: input.objective,
      brief: input.brief ?? null,
      targetAudience: input.targetAudience ?? [],
      platforms: input.platforms,
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      postsTarget: input.postsTarget ?? null,
      status: 'DRAFT',
    });
  }
  list(
    tx: Transaction,
    brandId: string,
    status: string | undefined,
    cursor: string | undefined,
    limit: number,
  ) {
    let query = tx.orm.public.Campaign.where({ brandId });
    if (status) query = query.where({ status });
    else query = query.where((c) => c.status.neq('ARCHIVED'));
    if (cursor) query = query.where((c) => c.id.gt(cursor));
    return query
      .orderBy((c) => c.id.asc())
      .limit(limit + 1)
      .all();
  }
  find(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId }).first();
  }
  findForUpdate(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId })
      .forNoKeyUpdate()
      .first();
  }
  update(tx: Transaction, id: string, brandId: string, input: CampaignInput) {
    return tx.orm.public.Campaign.where({ id, brandId }).update({
      ...input,
      updatedAt: new Date(),
    });
  }
  archive(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId }).update({
      status: 'ARCHIVED',
      updatedAt: new Date(),
    });
  }
}
