import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { isUuid, parsePagination } from '../brands/brand-input.js';
import { BrandsService } from '../brands/brands.service.js';
import { DatabaseService } from '../core/database.service.js';
import { assertCanCancel, assertCanRetry } from './publication-policy.js';
import { validateSchedule } from './publication-input.js';

const statuses = [
  'SCHEDULED',
  'QUEUED',
  'PUBLISHING',
  'PUBLISHED',
  'FAILED',
  'CANCELLED',
];
type Row = {
  id: string;
  postId: string;
  socialAccountId: string;
  status: string;
  scheduledAt: Date;
  publishedAt: Date | null;
  permalink: string | null;
  errorCode: string | null;
  retryOfPublicationId: string | null;
  createdAt: Date;
};
@Injectable()
export class PublicationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly brands: BrandsService,
  ) {}
  private map(row: Row, platform: string) {
    return {
      id: row.id,
      postId: row.postId,
      socialAccountId: row.socialAccountId,
      platform,
      status: row.status,
      scheduledAt: row.scheduledAt,
      publishedAt: row.publishedAt,
      permalink: row.permalink,
      ...(row.errorCode
        ? {
            error: {
              code: row.errorCode,
              message: 'Publication failed',
              retryable: false,
            },
          }
        : {}),
      retryOfPublicationId: row.retryOfPublicationId,
      createdAt: row.createdAt,
    };
  }
  async schedule(
    _subject: string,
    _postId: string,
    body: unknown,
  ): Promise<never> {
    validateSchedule(body);
    throw new NotImplementedException(
      'Publication scheduling is not available',
    );
  }
  async list(subject: string, input: Record<string, unknown>) {
    if (typeof input.brandId !== 'string' || !isUuid(input.brandId))
      throw new BadRequestException('Invalid brand');
    if (
      input.status !== undefined &&
      (typeof input.status !== 'string' || !statuses.includes(input.status))
    )
      throw new BadRequestException('Invalid status');
    const date = (v: unknown) => {
      if (v === undefined) return undefined;
      if (typeof v !== 'string' || !Number.isFinite(new Date(v).getTime()))
        throw new BadRequestException('Invalid date');
      return new Date(v);
    };
    const from = date(input.from),
      to = date(input.to),
      { cursor, limit } = parsePagination(input.cursor, input.limit);
    if (from && to && from >= to)
      throw new BadRequestException('Invalid date range');
    return this.brands.withAccess(subject, input.brandId, async (tx) => {
      const posts = await tx.orm.public.Post.where({
        brandId: input.brandId as string,
      })
        .select('id')
        .all();
      if (!posts.length)
        return { data: [], page: { hasMore: false, nextCursor: null } };
      let query = tx.orm.public.Publication.where((row) =>
        row.postId.in(posts.map((p) => p.id)),
      );
      if (input.status) query = query.where({ status: input.status as string });
      if (from) query = query.where((row) => row.scheduledAt.gte(from));
      if (to) query = query.where((row) => row.scheduledAt.lt(to));
      if (cursor) query = query.where((row) => row.id.gt(cursor));
      const rows = await query
        .orderBy((row) => row.id.asc())
        .limit(limit + 1)
        .all();
      const hasMore = rows.length > limit,
        page = rows.slice(0, limit);
      const accounts = page.length
        ? await tx.orm.public.SocialAccount.where((row) =>
            row.id.in(page.map((p) => p.socialAccountId)),
          )
            .select('id', 'platform')
            .all()
        : [];
      const platforms = new Map(
        accounts.map((account) => [account.id, account.platform]),
      );
      return {
        data: page.map((row) =>
          this.map(row, platforms.get(row.socialAccountId) ?? ''),
        ),
        page: { hasMore, nextCursor: hasMore ? page.at(-1)!.id : null },
      };
    });
  }
  private async locate(id: string) {
    if (!isUuid(id)) throw new NotFoundException('Publication not found');
    const row = await this.database.db.orm.public.Publication.where({ id })
      .select('postId')
      .first();
    const post =
      row &&
      (await this.database.db.orm.public.Post.where({ id: row.postId })
        .select('brandId')
        .first());
    if (!post) throw new NotFoundException('Publication not found');
    return post.brandId;
  }
  async get(subject: string, id: string) {
    const brandId = await this.locate(id);
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const row = await tx.orm.public.Publication.where({ id }).first();
      const post =
        row &&
        (await tx.orm.public.Post.where({ id: row.postId, brandId }).first());
      const account =
        row &&
        (await tx.orm.public.SocialAccount.where({
          id: row.socialAccountId,
          brandId,
        }).first());
      if (!row || !post || !account)
        throw new NotFoundException('Publication not found');
      return this.map(row, account.platform);
    });
  }
  async cancel(subject: string, id: string): Promise<void> {
    const brandId = await this.locate(id);
    await this.brands.withAccess(subject, brandId, async (tx) => {
      const row = await tx.orm.public.Publication.where({ id })
        .forNoKeyUpdate()
        .first();
      const post =
        row &&
        (await tx.orm.public.Post.where({ id: row.postId, brandId }).first());
      if (!row || !post) throw new NotFoundException('Publication not found');
      assertCanCancel(row);
      const job = await tx.orm.public.DurableJob.where({ id: row.jobId })
        .forNoKeyUpdate()
        .first();
      if (!job || !['PENDING', 'BLOCKED'].includes(job.status))
        throw new ConflictException('Publication cannot be cancelled');
      await tx.orm.public.DurableJob.where({ id: row.jobId }).update({
        status: 'CANCELLED',
        updatedAt: new Date(),
      });
      await tx.orm.public.Publication.where({ id }).update({
        status: 'CANCELLED',
        updatedAt: new Date(),
      });
    });
  }
  async retry(subject: string, id: string): Promise<never> {
    const brandId = await this.locate(id);
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const attempt = await tx.orm.public.Publication.where({ id })
        .forNoKeyUpdate()
        .first();
      const post =
        attempt &&
        (await tx.orm.public.Post.where({
          id: attempt.postId,
          brandId,
          deletedAt: null,
        })
          .forShare()
          .first());
      const account =
        attempt &&
        (await tx.orm.public.SocialAccount.where({
          id: attempt.socialAccountId,
          brandId,
        })
          .forShare()
          .first());
      if (!attempt || !post || !account)
        throw new NotFoundException('Publication not found');
      assertCanRetry(attempt);
      if (
        post.status !== 'APPROVED' ||
        account.status !== 'CONNECTED' ||
        !account.tokenEncrypted ||
        (account.expiresAt && account.expiresAt <= new Date())
      )
        throw new ConflictException('Publication cannot be retried');
      // Provenance, reservation and dispatch are not yet available; never create a false attempt.
      throw new NotImplementedException('Publication retry is not available');
    });
  }
}
