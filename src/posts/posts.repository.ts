import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type {
  CreatePostInput,
  PostFilters,
  UpdatePostInput,
} from './post-input.js';

/** Persist posts, design lookups and asset references within brand transactions. */
@Injectable()
export class PostsRepository {
  constructor(private readonly database: DatabaseService) {}
  /** Resolve the brand of a post that is not deleted. */
  findBrandId(id: string) {
    return this.database.db.orm.public.Post.where({ id, deletedAt: null })
      .select('brandId')
      .first();
  }
  /** Share-lock the post campaign within the same brand. */
  findCampaign(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Campaign.where({ id, brandId }).forShare().first();
  }
  /** Share-lock a ready, non-deleted asset within the same brand. */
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
  /** Insert a draft post with its initial content and schedule. */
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
  /** Persist an ordered reference from a post to an asset. */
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
  /** Fetch one extra post using the supplied brand-scoped filters. */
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
  /** Find design identifiers for a page of posts. */
  findDesigns(tx: Transaction, postIds: string[]) {
    return tx.orm.public.DesignDocument.where((doc) => doc.postId.in(postIds))
      .select('id', 'postId')
      .all();
  }
  /** Read a non-deleted post scoped to its brand. */
  find(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).first();
  }
  /** Lock a non-deleted post scoped to its brand. */
  lock(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null })
      .forNoKeyUpdate()
      .first();
  }
  /** Find the design document identifier for a post. */
  findDesign(tx: Transaction, postId: string) {
    return tx.orm.public.DesignDocument.where({ postId }).select('id').first();
  }
  /** Persist post changes, including an optional schedule update. */
  update(tx: Transaction, id: string, brandId: string, input: UpdatePostInput) {
    const { scheduledAt, ...fields } = input;
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).update({
      ...fields,
      ...(scheduledAt === undefined ? {} : { plannedAt: scheduledAt }),
      updatedAt: new Date(),
    });
  }
  /** Mark a post as deleted without removing its record. */
  delete(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.Post.where({ id, brandId, deletedAt: null }).update({
      deletedAt: new Date(),
      updatedAt: new Date(),
    });
  }
}
