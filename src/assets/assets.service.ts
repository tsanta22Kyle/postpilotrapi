import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import { QueueService } from '../queues/queue.service.js';
import { B2Storage } from './storage/b2-storage.js';
import { AssetsRepository } from './assets.repository.js';
import type { AssetUploadInput } from './asset-input.js';

type AssetRecord = {
  id: string;
  brandId: string;
  type: string;
  filename: string;
  mimeType: string;
  sizeBytes: bigint;
  status: string;
  originalVersionId: string | null;
  width: number | null;
  height: number | null;
  tags: unknown;
  createdAt: Date;
  uploadExpiresAt: Date;
  processingJobId: string;
  processingRunAt: Date;
  cleanupJobId: string | null;
  cleanupRunAt: Date | null;
  deletedAt: Date | null;
};

/** Verify that the uploaded object matches the asset before creating its job. */
function uploadedVersionId(
  metadata: Awaited<ReturnType<B2Storage['head']>>,
  asset: AssetRecord,
): string {
  if (
    !metadata?.versionId ||
    metadata.sizeBytes !== Number(asset.sizeBytes) ||
    metadata.mimeType !== asset.mimeType
  )
    throw new ConflictException(
      'Uploaded object is missing or does not match the declared size and type',
    );
  return metadata.versionId;
}

/** Reuse an existing durable cleanup intent when deletion is retried. */
function existingCleanupIntent(asset: AssetRecord, id: string) {
  if (!asset.deletedAt || !asset.cleanupJobId || !asset.cleanupRunAt)
    return null;
  return {
    id: asset.cleanupJobId,
    queue: 'assets' as const,
    operation: 'cleanup',
    recordId: id,
    runAt: asset.cleanupRunAt,
  };
}

/** Authorize asset operations and coordinate storage and durable jobs. */
@Injectable()
export class AssetsService {
  constructor(
    private readonly brands: BrandsService,
    private readonly storage: B2Storage,
    private readonly queue: QueueService,
    private readonly repository: AssetsRepository,
  ) {}
  /** Build a storage reference from an authorized asset record. */
  private ref(
    asset: AssetRecord,
    variant: 'original' | 'thumbnail' = 'original',
  ) {
    return { brandId: asset.brandId, assetId: asset.id, variant };
  }
  /** Lock a brand-scoped asset and reject missing or deleted records. */
  private async find(
    tx: Transaction,
    brandId: string,
    id: string,
    includeDeleted = false,
  ) {
    if (!isUuid(id)) throw new BadRequestException('Invalid asset ID');
    const asset = await this.repository.lockAsset(tx, brandId, id);
    if (!asset || (!includeDeleted && asset.deletedAt))
      throw new NotFoundException('Asset not found');
    return asset;
  }
  /** Map asset data and issue read URLs only for ready, undeleted assets. */
  private async map(tx: Transaction, asset: AssetRecord) {
    let url: string | null = null,
      thumbnailUrl: string | null = null;
    if (
      asset.status === 'READY' &&
      asset.originalVersionId &&
      !asset.deletedAt
    ) {
      url = await this.storage.createReadUrl(
        this.ref(asset),
        asset.originalVersionId,
      );
      const thumbnail = await this.repository.findThumbnail(tx, asset.id);
      if (thumbnail)
        thumbnailUrl = await this.storage.createReadUrl(
          this.ref(asset, 'thumbnail'),
          thumbnail.versionId,
        );
    }
    return {
      id: asset.id,
      brandId: asset.brandId,
      type: asset.type,
      filename: asset.filename,
      mimeType: asset.mimeType,
      sizeBytes: Number(asset.sizeBytes),
      status: asset.status,
      width: asset.width,
      height: asset.height,
      tags: asset.tags,
      url,
      thumbnailUrl,
      createdAt: asset.createdAt,
    };
  }
  /** Authorize the brand and create a bounded, presigned upload request. */
  requestUpload(subject: string, brandId: string, input: AssetUploadInput) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const id = randomUUID(),
        jobId = randomUUID(),
        now = new Date();
      const signed = await this.storage.createUpload(
        { brandId, assetId: id, variant: 'original' },
        input.mimeType,
        300,
      );
      const expiresAt = new Date(Date.now() + 300_000);
      const asset = await this.repository.create(
        tx,
        id,
        brandId,
        jobId,
        input,
        expiresAt,
        now,
      );
      return {
        asset: await this.map(tx, asset),
        uploadUrl: signed.url,
        method: signed.method,
        headers: signed.headers,
        expiresAt,
      };
    });
  }
  /** Verify the uploaded object and reserve its processing job. */
  async completeUpload(subject: string, brandId: string, id: string) {
    const result = await this.brands.withAccess(
      subject,
      brandId,
      async (tx) => {
        const asset = await this.find(tx, brandId, id);
        if (asset.status === 'PROCESSING')
          return {
            asset,
            intent: {
              id: asset.processingJobId,
              queue: 'assets' as const,
              operation: 'process',
              recordId: id,
              runAt: asset.processingRunAt,
            },
          };
        if (asset.status !== 'UPLOADING')
          throw new ConflictException('Asset cannot be completed');
        const metadata = await this.storage.head(this.ref(asset));
        const versionId = uploadedVersionId(metadata, asset);
        const runAt = new Date();
        const updated = await this.repository.markProcessing(
          tx,
          id,
          brandId,
          versionId,
          runAt,
        );
        if (!updated) throw new NotFoundException('Asset not found');
        await this.repository.createJob(
          tx,
          asset.processingJobId,
          'process',
          id,
          runAt,
        );
        return {
          asset: updated,
          intent: {
            id: asset.processingJobId,
            queue: 'assets' as const,
            operation: 'process',
            recordId: id,
            runAt,
          },
        };
      },
    );
    await this.queue.schedule(result.intent);
    return this.brands.withAccess(subject, brandId, (tx) =>
      this.map(tx, result.asset),
    );
  }
  /** Retrieve a single asset within the authorized brand. */
  get(subject: string, brandId: string, id: string) {
    return this.brands.withAccess(subject, brandId, async (tx) =>
      this.map(tx, await this.find(tx, brandId, id)),
    );
  }
  /** List authorized brand assets with cursor pagination. */
  list(
    subject: string,
    brandId: string,
    options: { type?: string; search?: string; cursor?: string; limit: number },
  ) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const rows = await this.repository.list(tx, brandId, options);
      const hasMore = rows.length > options.limit,
        page = rows.slice(0, options.limit);
      const data = [];
      for (const asset of page) data.push(await this.map(tx, asset));
      return {
        data,
        page: {
          hasMore,
          nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
        },
      };
    });
  }
  /** Mark an unreferenced asset for delayed, retryable cleanup. */
  async remove(subject: string, brandId: string, id: string) {
    const intent = await this.brands.withAccess(
      subject,
      brandId,
      async (tx) => {
        const asset = await this.find(tx, brandId, id, true);
        const existingIntent = existingCleanupIntent(asset, id);
        if (existingIntent) return existingIntent;
        if (asset.deletedAt)
          throw new ConflictException('Asset cleanup is not available');
        const referenced = await this.repository.findReference(tx, id);
        if (referenced)
          throw new ConflictException('Asset is referenced by a post');
        const now = new Date(),
          jobId = randomUUID(),
          runAt = new Date(
            Math.max(now.getTime(), asset.uploadExpiresAt.getTime() + 60_000),
          );
        await this.repository.clearBrandLogo(tx, brandId, id, now);
        await this.repository.markDeleted(tx, id, brandId, jobId, runAt, now);
        await this.repository.createJob(tx, jobId, 'cleanup', id, runAt);
        return {
          id: jobId,
          queue: 'assets' as const,
          operation: 'cleanup',
          recordId: id,
          runAt,
        };
      },
    );
    await this.queue.schedule(intent);
  }
}
