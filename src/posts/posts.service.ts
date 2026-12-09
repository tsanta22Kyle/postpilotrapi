import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import { PostsRepository } from './posts.repository.js';
import type {
  CreatePostInput,
  PostFilters,
  UpdatePostInput,
} from './post-input.js';

type PostRecord = {
  id: string;
  brandId: string;
  campaignId: string | null;
  title: string | null;
  platforms: unknown;
  postType: string | null;
  format: string | null;
  caption: string | null;
  hashtags: unknown;
  callToAction: string | null;
  plannedAt: Date | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
};
const transitions: Record<string, string[]> = {
  DRAFT: ['DRAFT', 'IN_REVIEW', 'ARCHIVED'],
  PLANNED: ['DRAFT', 'ARCHIVED'],
  IN_REVIEW: ['DRAFT', 'IN_REVIEW', 'APPROVED', 'ARCHIVED'],
  APPROVED: ['DRAFT', 'IN_REVIEW', 'APPROVED', 'ARCHIVED'],
};

/** Require a complete post before it leaves the planning stage. */
function validatePlanningTransition(
  current: Pick<PostRecord, 'status' | 'postType' | 'format'>,
  input: UpdatePostInput,
): void {
  if (
    current.status === 'PLANNED' &&
    input.status !== undefined &&
    (!(input.postType ?? current.postType) || !(input.format ?? current.format))
  )
    throw new ConflictException(
      'Post type and format are required before leaving planning',
    );
}

/** Require approved posts to return to draft or review before editing. */
function validateApprovedEdit(
  current: Pick<PostRecord, 'status'>,
  input: UpdatePostInput,
): void {
  if (
    current.status === 'APPROVED' &&
    Object.keys(input).some((key) => key !== 'status') &&
    !['DRAFT', 'IN_REVIEW'].includes(input.status ?? '')
  )
    throw new ConflictException(
      'Return the post to draft or review before editing',
    );
}

/** Enforce status transition and editing rules before updating a locked post. */
function validatePostUpdate(
  current: Pick<PostRecord, 'status' | 'postType' | 'format'>,
  input: UpdatePostInput,
): void {
  const allowed = transitions[current.status];
  if (
    !allowed ||
    (input.status !== undefined && !allowed.includes(input.status))
  )
    throw new ConflictException('Invalid post status transition');
  validatePlanningTransition(current, input);
  validateApprovedEdit(current, input);
}

/** Coordinate post operations with brand authorization and asset checks. */
@Injectable()
export class PostsService {
  constructor(
    private readonly repository: PostsRepository,
    private readonly brands: BrandsService,
  ) {}
  /** Map a post record and latest design identifier to the API. */
  private map(post: PostRecord, latestDesignId: string | null = null) {
    return {
      id: post.id,
      brandId: post.brandId,
      campaignId: post.campaignId,
      title: post.title,
      platforms: post.platforms,
      postType: post.postType,
      format: post.format,
      caption: post.caption,
      hashtags: post.hashtags,
      callToAction: post.callToAction,
      scheduledAt: post.plannedAt,
      status: post.status,
      latestDesignId,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
    };
  }
  /** Resolve and authorize a post before running a brand transaction. */
  private async withPost<T>(
    subject: string,
    id: string,
    operation: (tx: Transaction, brandId: string) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(id)) throw new BadRequestException('Invalid post ID');
    const post = await this.repository.findBrandId(id);
    if (!post) throw new NotFoundException('Post not found');
    try {
      return await this.brands.withAccess(subject, post.brandId, (tx) =>
        operation(tx, post.brandId),
      );
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Post not found');
      throw error;
    }
  }

  /** Check every referenced asset under the existing brand transaction. */
  private async assertReferencesAvailable(
    tx: Transaction,
    brandId: string,
    assetIds: string[],
  ): Promise<void> {
    // Stable lock order prevents conflicting requests from acquiring assets in opposite orders.
    for (const assetId of [...assetIds].sort()) {
      const asset = await this.repository.findReadyAsset(tx, assetId, brandId);
      if (!asset) throw new BadRequestException('Reference asset unavailable');
    }
  }

  /** Create a draft post after checking its campaign and reference assets. */
  // Keep pre-transaction input errors as promise rejections. skipcq: JS-0116
  async create(subject: string, input: CreatePostInput) {
    return this.brands.withAccess(subject, input.brandId, async (tx) => {
      if (input.campaignId) {
        const campaign = await this.repository.findCampaign(
          tx,
          input.campaignId,
          input.brandId,
        );
        if (!campaign || campaign.status === 'ARCHIVED')
          throw new BadRequestException('Campaign unavailable');
      }
      await this.assertReferencesAvailable(
        tx,
        input.brandId,
        input.referenceAssetIds,
      );
      const post = await this.repository.create(tx, input);
      for (const [sortOrder, assetId] of input.referenceAssetIds.entries())
        await this.repository.addReference(tx, post.id, assetId, sortOrder);
      return this.map(post);
    });
  }
  /** List posts and their latest design identifiers for an authorized brand. */
  // Keep pre-transaction input errors as promise rejections. skipcq: JS-0116
  async list(subject: string, filters: PostFilters) {
    return this.brands.withAccess(subject, filters.brandId, async (tx) => {
      const rows = await this.repository.list(tx, filters);
      const hasMore = rows.length > filters.limit,
        page = rows.slice(0, filters.limit);
      const designs = page.length
        ? await this.repository.findDesigns(
            tx,
            page.map((post) => post.id),
          )
        : [];
      const designIds = new Map(
        designs.map((design) => [design.postId, design.id]),
      );
      return {
        data: page.map((post) =>
          this.map(post, designIds.get(post.id) ?? null),
        ),
        page: {
          hasMore,
          nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
        },
      };
    });
  }
  /** Return an authorized post and its latest design identifier. */
  get(subject: string, id: string) {
    return this.withPost(subject, id, async (tx, brandId) => {
      const post = await this.repository.find(tx, id, brandId);
      if (!post) throw new NotFoundException('Post not found');
      const design = await this.repository.findDesign(tx, id);
      return this.map(post, design?.id ?? null);
    });
  }
  /** Apply permitted edits and status transitions to a locked post. */
  update(subject: string, id: string, input: UpdatePostInput) {
    return this.withPost(subject, id, async (tx, brandId) => {
      const current = await this.repository.lock(tx, id, brandId);
      if (!current) throw new NotFoundException('Post not found');
      validatePostUpdate(current, input);
      const post = await this.repository.update(tx, id, brandId, input);
      if (!post) throw new NotFoundException('Post not found');
      const design = await this.repository.findDesign(tx, id);
      return this.map(post, design?.id ?? null);
    });
  }
  /** Soft-delete an authorized draft post. */
  delete(subject: string, id: string) {
    return this.withPost(subject, id, async (tx, brandId) => {
      const post = await this.repository.lock(tx, id, brandId);
      if (!post) throw new NotFoundException('Post not found');
      if (post.status !== 'DRAFT')
        throw new ConflictException('Only draft posts can be deleted');
      await this.repository.delete(tx, id, brandId);
    });
  }
}
