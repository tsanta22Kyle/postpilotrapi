import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import { DatabaseService } from '../core/database.service.js';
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

@Injectable()
export class PostsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly brands: BrandsService,
  ) {}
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
  private async withPost<T>(
    subject: string,
    id: string,
    operation: (tx: Transaction, brandId: string) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(id)) throw new BadRequestException('Invalid post ID');
    const post = await this.database.db.orm.public.Post.where({
      id,
      deletedAt: null,
    })
      .select('brandId')
      .first();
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
  async create(subject: string, input: CreatePostInput) {
    return this.brands.withAccess(subject, input.brandId, async (tx) => {
      if (input.campaignId) {
        const campaign = await tx.orm.public.Campaign.where({
          id: input.campaignId,
          brandId: input.brandId,
        })
          .forShare()
          .first();
        if (!campaign || campaign.status === 'ARCHIVED')
          throw new BadRequestException('Campaign unavailable');
      }
      for (const id of [...input.referenceAssetIds].sort()) {
        const asset = await tx.orm.public.Asset.where({
          id,
          brandId: input.brandId,
          status: 'READY',
          deletedAt: null,
        })
          .forShare()
          .first();
        if (!asset)
          throw new BadRequestException('Reference asset unavailable');
      }
      const post = await tx.orm.public.Post.create({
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
      for (const [sortOrder, assetId] of input.referenceAssetIds.entries())
        await tx.orm.public.PostAsset.create({
          postId: post.id,
          assetId,
          role: 'REFERENCE',
          sortOrder,
        });
      return this.map(post);
    });
  }
  async list(subject: string, filters: PostFilters) {
    return this.brands.withAccess(subject, filters.brandId, async (tx) => {
      let query = tx.orm.public.Post.where({
        brandId: filters.brandId,
        deletedAt: null,
      });
      if (filters.status) query = query.where({ status: filters.status });
      else query = query.where((post) => post.status.neq('ARCHIVED'));
      if (filters.campaignId)
        query = query.where({ campaignId: filters.campaignId });
      if (filters.from)
        query = query.where((post) => post.plannedAt.gte(filters.from!));
      if (filters.to)
        query = query.where((post) => post.plannedAt.lt(filters.to!));
      if (filters.cursor)
        query = query.where((post) => post.id.gt(filters.cursor!));
      const rows = await query
        .orderBy((post) => post.id.asc())
        .limit(filters.limit + 1)
        .all();
      const hasMore = rows.length > filters.limit,
        page = rows.slice(0, filters.limit);
      const designs = page.length
        ? await tx.orm.public.DesignDocument.where((doc) =>
            doc.postId.in(page.map((post) => post.id)),
          )
            .select('id', 'postId')
            .all()
        : [];
      const designIds = new Map(
        designs.map((design) => [design.postId, design.id]),
      );
      return {
        data: page.map((post) =>
          this.map(post, designIds.get(post.id) ?? null),
        ),
        page: { hasMore, nextCursor: hasMore ? page.at(-1)!.id : null },
      };
    });
  }
  async get(subject: string, id: string) {
    return this.withPost(subject, id, async (tx, brandId) => {
      const post = await tx.orm.public.Post.where({
        id,
        brandId,
        deletedAt: null,
      }).first();
      if (!post) throw new NotFoundException('Post not found');
      const design = await tx.orm.public.DesignDocument.where({ postId: id })
        .select('id')
        .first();
      return this.map(post, design?.id ?? null);
    });
  }
  async update(subject: string, id: string, input: UpdatePostInput) {
    return this.withPost(subject, id, async (tx, brandId) => {
      const current = await tx.orm.public.Post.where({
        id,
        brandId,
        deletedAt: null,
      })
        .forNoKeyUpdate()
        .first();
      if (!current) throw new NotFoundException('Post not found');
      const allowed = transitions[current.status];
      if (
        !allowed ||
        (input.status !== undefined && !allowed.includes(input.status))
      )
        throw new ConflictException('Invalid post status transition');
      if (
        current.status === 'PLANNED' &&
        input.status !== undefined &&
        (!(input.postType ?? current.postType) ||
          !(input.format ?? current.format))
      )
        throw new ConflictException(
          'Post type and format are required before leaving planning',
        );
      if (
        current.status === 'APPROVED' &&
        Object.keys(input).some((key) => key !== 'status') &&
        !['DRAFT', 'IN_REVIEW'].includes(input.status ?? '')
      )
        throw new ConflictException(
          'Return the post to draft or review before editing',
        );
      const { scheduledAt, ...fields } = input;
      const post = await tx.orm.public.Post.where({
        id,
        brandId,
        deletedAt: null,
      }).update({
        ...fields,
        ...(scheduledAt === undefined ? {} : { plannedAt: scheduledAt }),
        updatedAt: new Date(),
      });
      if (!post) throw new NotFoundException('Post not found');
      const design = await tx.orm.public.DesignDocument.where({ postId: id })
        .select('id')
        .first();
      return this.map(post, design?.id ?? null);
    });
  }
  async delete(subject: string, id: string) {
    return this.withPost(subject, id, async (tx, brandId) => {
      const post = await tx.orm.public.Post.where({
        id,
        brandId,
        deletedAt: null,
      })
        .forNoKeyUpdate()
        .first();
      if (!post) throw new NotFoundException('Post not found');
      if (post.status !== 'DRAFT')
        throw new ConflictException('Only draft posts can be deleted');
      await tx.orm.public.Post.where({ id, brandId, deletedAt: null }).update({
        deletedAt: new Date(),
        updatedAt: new Date(),
      });
    });
  }
}
