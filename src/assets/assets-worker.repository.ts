import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';
import type { QueueHandlerContext } from '../queues/queue-execution.types.js';
import type { AssetObjectVariant } from './storage/b2-storage.js';

type VariantOutput = {
  variant: AssetObjectVariant;
  versionId: string;
  width: number;
  height: number;
  sizeBytes: bigint;
};
/** Provide transactional persistence for asset workers and recovery. */
@Injectable()
export class AssetsWorkerRepository {
  constructor(private readonly database: DatabaseService) {}
  transaction<T>(run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.db.transaction(run);
  }
  /** Lock the asset while a worker updates its processing or cleanup state. */
  lockAsset(tx: Transaction, id: string) {
    return tx.orm.public.Asset.where({ id }).forNoKeyUpdate().first();
  }
  /** Find a durable job associated with an asset. */
  findJob(tx: Transaction, id: string) {
    return tx.orm.public.DurableJob.where({ id }).first();
  }
  /** Schedule or renew an asset cleanup intent transactionally. */
  async scheduleCleanup(
    tx: Transaction,
    assetId: string,
    delayHours: 1 | 24,
  ): Promise<void> {
    const id = randomUUID();
    await tx.execute(
      tx.raw
        .sql`INSERT INTO "public"."DurableJob" ("id", "queue", "operation", "recordId", "runAt", "status") VALUES (${id}::uuid, 'assets', 'cleanup', ${assetId}::uuid, clock_timestamp() + (${delayHours} * interval '1 hour'), 'PENDING')`
        .affectedCount()
        .build(),
    );
    const job = await this.findJob(tx, id);
    if (!job) throw new Error('Cleanup job was not persisted');
    await tx.orm.public.Asset.where({ id: assetId }).update({
      cleanupJobId: id,
      cleanupRunAt: job.runAt,
      updatedAt: new Date(),
    });
  }
  /** Verify that the worker still owns the matching fenced job lease. */
  async hasLease(
    tx: Transaction,
    context: QueueHandlerContext,
    operation: string,
  ) {
    const result = await tx.execute(
      tx.raw
        .sql`UPDATE "public"."DurableJob" SET "updatedAt" = "updatedAt" WHERE "id" = ${context.jobId}::uuid AND "recordId" = ${context.recordId}::uuid AND "queue" = 'assets' AND "operation" = ${operation} AND "status" = 'RUNNING' AND "leaseToken" IS NOT NULL AND "fence" = ${context.fence.toString()}::bigint AND "leaseExpiresAt" > clock_timestamp()`
        .affectedCount()
        .build(),
    );
    return result.affectedRows === 1;
  }
  /** Check the cleanup deadline against the database clock. */
  async isCleanupDue(tx: Transaction, assetId: string) {
    const result = await tx.execute(
      tx.raw
        .sql`UPDATE "public"."Asset" SET "updatedAt" = "updatedAt" WHERE "id" = ${assetId}::uuid AND "cleanupRunAt" <= clock_timestamp()`
        .affectedCount()
        .build(),
    );
    return result.affectedRows === 1;
  }
  /** Persist metadata for an uploaded image variant. */
  saveVariant(tx: Transaction, assetId: string, output: VariantOutput) {
    const fields = { ...output, mimeType: 'image/webp' };
    return tx.orm.public.AssetVariant.where({
      assetId,
      variant: output.variant,
    }).upsert({ create: { assetId, ...fields }, update: fields });
  }
  /** Mark an asset ready after its image variants are persisted. */
  markReady(tx: Transaction, id: string, width: number, height: number) {
    return tx.orm.public.Asset.where({ id }).update({
      status: 'READY',
      width,
      height,
      processingError: null,
      updatedAt: new Date(),
    });
  }
  /** Mark an asset failed after processing exhausts its attempts. */
  markFailed(tx: Transaction, id: string) {
    return tx.orm.public.Asset.where({ id }).update({
      status: 'FAILED',
      processingError: 'PROCESSING_FAILED',
      updatedAt: new Date(),
    });
  }
  /** Read a bounded page of deleted assets for cleanup recovery. */
  scanDeleted(cursor: string | undefined) {
    let query = this.database.db.orm.public.Asset.where((asset) =>
      asset.deletedAt.isNotNull(),
    );
    if (cursor) query = query.where((asset) => asset.id.gt(cursor));
    return query
      .select('id')
      .orderBy((asset) => asset.id.asc())
      .limit(100)
      .all();
  }
}
