import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { isUuid, parsePagination } from '../brands/brand-input.js';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { PublicationsRepository } from './publications.repository.js';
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

/** Parse an optional publication date filter. */
function parseFilterDate(value: unknown): Date | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !Number.isFinite(new Date(value).getTime()))
    throw new BadRequestException('Invalid date');
  return new Date(value);
}

/** Retry only approved posts on connected, unexpired accounts with a token. */
function assertRetryDestination(
  post: { status: string },
  account: {
    status: string;
    tokenEncrypted: string | null;
    expiresAt: Date | null;
  },
): void {
  if (
    post.status !== 'APPROVED' ||
    account.status !== 'CONNECTED' ||
    !account.tokenEncrypted ||
    (account.expiresAt && account.expiresAt <= new Date())
  )
    throw new ConflictException('Publication cannot be retried');
}

/** Provide brand-authorized publication reads and cancellation. */
@Injectable()
export class PublicationsService {
  constructor(
    private readonly repository: PublicationsRepository,
    private readonly brands: BrandsService,
  ) {}
  /** Map a publication record and platform to the API response. */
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
  /** Validate scheduling input and report that scheduling is unavailable. */
  // Keep validation and unavailable-route errors as promise rejections. skipcq: JS-0116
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
  /** List publications belonging to posts in an authorized brand. */
  // Keep validation and unavailable-route errors as promise rejections. skipcq: JS-0116
  async list(subject: string, input: Record<string, unknown>) {
    if (typeof input.brandId !== 'string' || !isUuid(input.brandId))
      throw new BadRequestException('Invalid brand');
    if (
      input.status !== undefined &&
      (typeof input.status !== 'string' || !statuses.includes(input.status))
    )
      throw new BadRequestException('Invalid status');
    const from = parseFilterDate(input.from),
      to = parseFilterDate(input.to),
      { cursor, limit } = parsePagination(input.cursor, input.limit);
    if (from && to && from >= to)
      throw new BadRequestException('Invalid date range');
    return this.brands.withAccess(subject, input.brandId, async (tx) => {
      const posts = await this.repository.listPostIds(
        tx,
        input.brandId as string,
      );
      if (!posts.length)
        return { data: [], page: { hasMore: false, nextCursor: null } };
      const rows = await this.repository.list(
        tx,
        posts.map((p) => p.id),
        input.status as string | undefined,
        from,
        to,
        cursor,
        limit,
      );
      const hasMore = rows.length > limit,
        page = rows.slice(0, limit);
      const accounts = page.length
        ? await this.repository.listPlatforms(
            tx,
            page.map((p) => p.socialAccountId),
          )
        : [];
      const platforms = new Map(
        accounts.map((account) => [account.id, account.platform]),
      );
      return {
        data: page.map((row) =>
          this.map(row, platforms.get(row.socialAccountId) ?? ''),
        ),
        page: {
          hasMore,
          nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
        },
      };
    });
  }
  /** Resolve a publication brand without exposing missing records. */
  private async locate(id: string) {
    if (!isUuid(id)) throw new NotFoundException('Publication not found');
    const row = await this.repository.findPostId(id);
    const post = row && (await this.repository.findPostBrandId(row.postId));
    if (!post) throw new NotFoundException('Publication not found');
    return post.brandId;
  }

  /** Load the publication and its associated records within the authorized brand. */
  private async findVisiblePublication(
    tx: Transaction,
    id: string,
    brandId: string,
  ) {
    const row = await this.repository.find(tx, id);
    const post =
      row && (await this.repository.findPost(tx, row.postId, brandId));
    const account =
      row &&
      (await this.repository.findAccount(tx, row.socialAccountId, brandId));
    if (!row || !post || !account)
      throw new NotFoundException('Publication not found');
    return { row, account };
  }

  /** Lock a publication and confirm its post belongs to the authorized brand. */
  private async lockVisiblePublication(
    tx: Transaction,
    id: string,
    brandId: string,
  ) {
    const row = await this.repository.lock(tx, id);
    const post =
      row && (await this.repository.findPost(tx, row.postId, brandId));
    if (!row || !post) throw new NotFoundException('Publication not found');
    return row;
  }

  /** Return an authorized publication and its social platform. */
  async get(subject: string, id: string) {
    const brandId = await this.locate(id);
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const { row, account } = await this.findVisiblePublication(
        tx,
        id,
        brandId,
      );
      return this.map(row, account.platform);
    });
  }
  /** Cancel an eligible publication and its pending job atomically. */
  async cancel(subject: string, id: string): Promise<void> {
    const brandId = await this.locate(id);
    await this.brands.withAccess(subject, brandId, async (tx) => {
      const row = await this.lockVisiblePublication(tx, id, brandId);
      assertCanCancel(row);
      const job = await this.repository.lockJob(tx, row.jobId);
      if (!job || !['PENDING', 'BLOCKED'].includes(job.status))
        throw new ConflictException('Publication cannot be cancelled');
      await this.repository.cancelJob(tx, row.jobId);
      await this.repository.cancel(tx, id);
    });
  }
  /** Check retry eligibility before reporting retry as unavailable. */
  async retry(subject: string, id: string): Promise<never> {
    const brandId = await this.locate(id);
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const attempt = await this.repository.lock(tx, id);
      const post =
        attempt &&
        (await this.repository.lockRetryPost(tx, attempt.postId, brandId));
      const account =
        attempt &&
        (await this.repository.lockRetryAccount(
          tx,
          attempt.socialAccountId,
          brandId,
        ));
      if (!attempt || !post || !account)
        throw new NotFoundException('Publication not found');
      assertCanRetry(attempt);
      assertRetryDestination(post, account);
      // Provenance, reservation and dispatch are not yet available; never create a false attempt.
      throw new NotImplementedException('Publication retry is not available');
    });
  }
}
