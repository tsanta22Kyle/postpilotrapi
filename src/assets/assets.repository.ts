import { Injectable } from '@nestjs/common';
import type { Transaction } from '../brands/brands.repository.js';
import type { AssetUploadInput } from './asset-input.js';

/** Persist brand-scoped assets and their durable job intents. */
@Injectable()
export class AssetsRepository {
  /** Lock one asset within its brand for a transactional operation. */
  lockAsset(tx: Transaction, brandId: string, id: string) {
    return tx.orm.public.Asset.where({ brandId, id }).forNoKeyUpdate().first();
  }
  /** Find the stored thumbnail variant for an asset. */
  findThumbnail(tx: Transaction, assetId: string) {
    return tx.orm.public.AssetVariant.where({
      assetId,
      variant: 'thumbnail',
    }).first();
  }
  /** Persist a new upload and its processing job identifier. */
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
  /** Record the verified original version and processing time. */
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
  /** Create a durable asset processing or cleanup job in the transaction. */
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
  /** List undeleted brand assets using escaped search and cursor pagination. */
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
  /** Check whether a post references the asset. */
  findReference(tx: Transaction, assetId: string) {
    return tx.orm.public.PostAsset.where({ assetId }).select('id').first();
  }
  /** Remove the brand logo reference before marking an asset deleted. */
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
  /** Tombstone an asset and record its delayed cleanup job. */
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
