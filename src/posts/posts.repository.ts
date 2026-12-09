import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type {
  CreatePostInput,
  PostFilters,
  UpdatePostInput,
} from './post-input.js';

@Injectable()
export class PostsRepository {
  constructor(private readonly database: DatabaseService) {}
  findBrandId(id: string) {
    return this.database.db.orm.public.Post.where({ id, deletedAt: null })
      .select('brandId')
      .first();
  }
  findCampaign(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId }).forShare().first();
  }
  findReadyAsset(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Asset.where({
      id,
      brandId,
      status: 'READY',
      deletedAt: null,
    })
      .forShare()
      .first();
  }
  create(tx: Transaction, input: CreatePostInput) {
    return tx.orm.public.Post.create({
      brandId: input.brandId,
      campaignId: input.campaignId ?? null,
      platforms: input.platforms,
      postType: input.postType,
      format: input.format,
      brief: input.brief,
      plannedAt: input.scheduledAt ?? null,
      hashtags: [],
      status: 'DRAFT',
    });
  }
  addReference(
    tx: Transaction,
    postId: string,
    assetId: string,
    sortOrder: number,
  ) {
    return tx.orm.public.PostAsset.create({
      postId,
      assetId,
      role: 'REFERENCE',
      sortOrder,
    });
  }
  // Independent optional filters keep the query explicit. skipcq: JS-R1005
  list(tx: Transaction, filters: PostFilters) {
    let query = tx.orm.public.Post.where({
      brandId: filters.brandId,
      deletedAt: null,
    });
    if (filters.status) query = query.where({ status: filters.status });
    else query = query.where((post) => post.status.neq('ARCHIVED'));
    if (filters.campaignId)
      query = query.where({ campaignId: filters.campaignId });
    const { from, to, cursor } = filters;
    if (from) query = query.where((post) => post.plannedAt.gte(from));
    if (to) query = query.where((post) => post.plannedAt.lt(to));
    if (cursor) query = query.where((post) => post.id.gt(cursor));
    return query
      .orderBy((post) => post.id.asc())
      .limit(filters.limit + 1)
      .all();
  }
  findDesigns(tx: Transaction, postIds: string[]) {
    return tx.orm.public.DesignDocument.where((doc) => doc.postId.in(postIds))
      .select('id', 'postId')
      .all();
  }
  find(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).first();
  }
  lock(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null })
      .forNoKeyUpdate()
      .first();
  }
  findDesign(tx: Transaction, postId: string) {
    return tx.orm.public.DesignDocument.where({ postId }).select('id').first();
  }
  update(tx: Transaction, id: string, brandId: string, input: UpdatePostInput) {
    const { scheduledAt, ...fields } = input;
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).update({
      ...fields,
      ...(scheduledAt === undefined ? {} : { plannedAt: scheduledAt }),
      updatedAt: new Date(),
    });
  }
  delete(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).update({
      deletedAt: new Date(),
      updatedAt: new Date(),
    });
  }
}
