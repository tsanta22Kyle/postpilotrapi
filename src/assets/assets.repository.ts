import { Injectable } from '@nestjs/common';
import type { Transaction } from '../brands/brands.repository.js';
import type { AssetUploadInput } from './asset-input.js';

@Injectable()
export class AssetsRepository {
  lockAsset(tx: Transaction, brandId: string, id: string) {
    return tx.orm.public.Asset.where({ brandId, id }).forNoKeyUpdate().first();
  }
  findThumbnail(tx: Transaction, assetId: string) {
    return tx.orm.public.AssetVariant.where({
      assetId,
      variant: 'thumbnail',
    }).first();
  }
  create(
    tx: Transaction,
    id: string,
    brandId: string,
    jobId: string,
    input: AssetUploadInput,
    expiresAt: Date,
    now: Date,
  ) {
    return tx.orm.public.Asset.create({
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
  }
  markProcessing(
    tx: Transaction,
    id: string,
    brandId: string,
    originalVersionId: string,
    runAt: Date,
  ) {
    return tx.orm.public.Asset.where({ id, brandId }).update({
      status: 'PROCESSING',
      originalVersionId,
      processingRunAt: runAt,
      updatedAt: runAt,
    });
  }
  createJob(
    tx: Transaction,
    id: string,
    operation: 'process' | 'cleanup',
    recordId: string,
    runAt: Date,
  ) {
    return tx.orm.public.DurableJob.create({
      id,
      queue: 'assets',
      operation,
      recordId,
      runAt,
      status: 'PENDING',
    });
  }
  list(
    tx: Transaction,
    brandId: string,
    options: { type?: string; search?: string; cursor?: string; limit: number },
  ) {
    let query = tx.orm.public.Asset.where({ brandId, deletedAt: null });
    if (options.type) query = query.where({ type: options.type });
    const { search, cursor } = options;
    if (search)
      query = query.where((asset) =>
        asset.filename.ilike(`%${search.replace(/[\\%_]/g, '\\$&')}%`),
      );
    if (cursor) query = query.where((asset) => asset.id.gt(cursor));
    return query
      .orderBy((asset) => asset.id.asc())
      .limit(options.limit + 1)
      .all();
  }
  findReference(tx: Transaction, assetId: string) {
    return tx.orm.public.PostAsset.where({ assetId }).select('id').first();
  }
  clearBrandLogo(
    tx: Transaction,
    brandId: string,
    logoAssetId: string,
    now: Date,
  ) {
    return tx.orm.public.BrandKit.where({ brandId, logoAssetId }).update({
      logoAssetId: null,
      updatedAt: now,
    });
  }
  markDeleted(
    tx: Transaction,
    id: string,
    brandId: string,
    cleanupJobId: string,
    cleanupRunAt: Date,
    now: Date,
  ) {
    return tx.orm.public.Asset.where({ id, brandId }).update({
      deletedAt: now,
      cleanupJobId,
      cleanupRunAt,
      updatedAt: now,
    });
  }
}
