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

@Injectable()
export class AssetsService {
  constructor(
    private readonly brands: BrandsService,
    private readonly storage: B2Storage,
    private readonly queue: QueueService,
  ) {}
  private ref(
    asset: AssetRecord,
    variant: 'original' | 'thumbnail' = 'original',
  ) {
    return { brandId: asset.brandId, assetId: asset.id, variant };
  }
  private async find(
    tx: Transaction,
    brandId: string,
    id: string,
    includeDeleted = false,
  ) {
    if (!isUuid(id)) throw new BadRequestException('Invalid asset ID');
    const asset = await tx.orm.public.Asset.where({ brandId, id })
      .forNoKeyUpdate()
      .first();
    if (!asset || (!includeDeleted && asset.deletedAt))
      throw new NotFoundException('Asset not found');
    return asset;
  }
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
      const thumbnail = await tx.orm.public.AssetVariant.where({
        assetId: asset.id,
        variant: 'thumbnail',
      }).first();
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
  async requestUpload(
    subject: string,
    brandId: string,
    input: AssetUploadInput,
  ) {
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
      const asset = await tx.orm.public.Asset.create({
        id,
        brandId,
        type: input.type,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: BigInt(input.sizeBytes),
        tags: [],
        status: 'UPLOADING',
        uploadExpiresAt: expiresAt,
        processingJobId: jobId,
        processingRunAt: now,
      });
      return {
        asset: await this.map(tx, asset),
        uploadUrl: signed.url,
        method: signed.method,
        headers: signed.headers,
        expiresAt,
      };
    });
  }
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
        if (
          !metadata?.versionId ||
          metadata.sizeBytes !== Number(asset.sizeBytes) ||
          metadata.mimeType !== asset.mimeType
        )
          throw new ConflictException(
            'Uploaded object is missing or does not match the declared size and type',
          );
        const runAt = new Date();
        const updated = await tx.orm.public.Asset.where({ id, brandId }).update(
          {
            status: 'PROCESSING',
            originalVersionId: metadata.versionId,
            processingRunAt: runAt,
            updatedAt: runAt,
          },
        );
        if (!updated) throw new NotFoundException('Asset not found');
        await tx.orm.public.DurableJob.create({
          id: asset.processingJobId,
          queue: 'assets',
          operation: 'process',
          recordId: id,
          runAt,
          status: 'PENDING',
        });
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
  async get(subject: string, brandId: string, id: string) {
    return this.brands.withAccess(subject, brandId, async (tx) =>
      this.map(tx, await this.find(tx, brandId, id)),
    );
  }
  async list(
    subject: string,
    brandId: string,
    options: { type?: string; search?: string; cursor?: string; limit: number },
  ) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      let query = tx.orm.public.Asset.where({ brandId, deletedAt: null });
      if (options.type) query = query.where({ type: options.type });
      if (options.search)
        query = query.where((asset) =>
          asset.filename.ilike(
            `%${options.search!.replace(/[\\%_]/g, '\\$&')}%`,
          ),
        );
      if (options.cursor)
        query = query.where((asset) => asset.id.gt(options.cursor!));
      const rows = await query
        .orderBy((asset) => asset.id.asc())
        .limit(options.limit + 1)
        .all();
      const hasMore = rows.length > options.limit,
        page = rows.slice(0, options.limit);
      const data = [];
      for (const asset of page) data.push(await this.map(tx, asset));
      return {
        data,
        page: { hasMore, nextCursor: hasMore ? page.at(-1)!.id : null },
      };
    });
  }
  async remove(subject: string, brandId: string, id: string) {
    const intent = await this.brands.withAccess(
      subject,
      brandId,
      async (tx) => {
        const asset = await this.find(tx, brandId, id, true);
        if (asset.deletedAt && asset.cleanupJobId && asset.cleanupRunAt)
          return {
            id: asset.cleanupJobId,
            queue: 'assets' as const,
            operation: 'cleanup',
            recordId: id,
            runAt: asset.cleanupRunAt,
          };
        if (asset.deletedAt)
          throw new ConflictException('Asset cleanup is not available');
        const referenced = await tx.orm.public.PostAsset.where({ assetId: id })
          .select('id')
          .first();
        if (referenced)
          throw new ConflictException('Asset is referenced by a post');
        const now = new Date(),
          jobId = randomUUID(),
          runAt = new Date(
            Math.max(now.getTime(), asset.uploadExpiresAt.getTime() + 60_000),
          );
        await tx.orm.public.BrandKit.where({ brandId, logoAssetId: id }).update(
          {
            logoAssetId: null,
            updatedAt: now,
          },
        );
        await tx.orm.public.Asset.where({ id, brandId }).update({
          deletedAt: now,
          cleanupJobId: jobId,
          cleanupRunAt: runAt,
          updatedAt: now,
        });
        await tx.orm.public.DurableJob.create({
          id: jobId,
          queue: 'assets',
          operation: 'cleanup',
          recordId: id,
          runAt,
          status: 'PENDING',
        });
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
