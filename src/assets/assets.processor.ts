import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import sharp from 'sharp';
import { DatabaseService } from '../core/database.service.js';
import {
  QUEUE_HANDLERS,
  type QueueHandler,
  type QueueHandlerContext,
} from '../queues/queue-execution.types.js';
import { MAX_ASSET_BYTES } from './asset-input.js';
import { B2Storage, type AssetObjectVariant } from './storage/b2-storage.js';
import { scheduleCleanup } from './cleanup-scheduling.js';

@Injectable()
export class AssetsProcessor implements OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: B2Storage,
    @Inject(QUEUE_HANDLERS) private readonly registry: QueueHandler[],
  ) {}
  onModuleInit(): void {
    for (const handler of this.handlers()) {
      if (
        this.registry.some(
          (existing) =>
            existing.queue === handler.queue &&
            existing.operation === handler.operation,
        )
      )
        throw new Error('Duplicate asset queue handler');
      this.registry.push(handler);
    }
  }
  handlers(): QueueHandler[] {
    return [
      {
        queue: 'assets',
        operation: 'process',
        run: (context) => this.process(context),
      },
      {
        queue: 'assets',
        operation: 'cleanup',
        run: (context) => this.cleanup(context),
      },
    ];
  }
  private async assertLease(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    context: QueueHandlerContext,
    operation: string,
  ) {
    if (context.signal.aborted) throw new Error('Asset job lease lost');
    const result = await tx.execute(
      tx.raw
        .sql`UPDATE "public"."DurableJob" SET "updatedAt" = "updatedAt" WHERE "id" = ${context.jobId}::uuid AND "recordId" = ${context.recordId}::uuid AND "queue" = 'assets' AND "operation" = ${operation} AND "status" = 'RUNNING' AND "leaseToken" IS NOT NULL AND "fence" = ${context.fence.toString()}::bigint AND "leaseExpiresAt" > clock_timestamp()`
        .affectedCount()
        .build(),
    );
    if (result.affectedRows !== 1 || context.signal.aborted)
      throw new Error('Asset job lease lost');
  }
  async process(context: QueueHandlerContext): Promise<void> {
    try {
      await context.checkpoint();
      await this.database.db.transaction(async (tx) => {
        const asset = await tx.orm.public.Asset.where({ id: context.recordId })
          .forNoKeyUpdate()
          .first();
        if (!asset || asset.processingJobId !== context.jobId)
          throw new Error('Asset job does not match');
        if (asset.deletedAt || asset.status === 'READY') return;
        if (asset.status !== 'PROCESSING' || !asset.originalVersionId)
          throw new Error('Asset is not processable');
        const ref = {
          brandId: asset.brandId,
          assetId: asset.id,
          variant: 'original' as const,
        };
        await context.checkpoint();
        const source = await this.storage.openRead(
          ref,
          asset.originalVersionId,
          context.signal,
        );
        if (
          source.ContentLength !== Number(asset.sizeBytes) ||
          source.ContentType !== asset.mimeType ||
          !source.Body ||
          typeof (source.Body as unknown as AsyncIterable<Uint8Array>)[
            Symbol.asyncIterator
          ] !== 'function'
        )
          throw new Error('Invalid original object');
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of source.Body as unknown as AsyncIterable<Uint8Array>) {
          if (context.signal.aborted) throw new Error('Asset job aborted');
          const buffer = Buffer.from(chunk);
          total += buffer.length;
          if (total > MAX_ASSET_BYTES || total > Number(asset.sizeBytes))
            throw new Error('Original object too large');
          chunks.push(buffer);
        }
        if (total !== Number(asset.sizeBytes))
          throw new Error('Original object size mismatch');
        const bytes = Buffer.concat(chunks, total);
        await context.checkpoint();
        const metadata = await sharp(bytes, {
          limitInputPixels: 40_000_000,
          failOn: 'error',
        }).metadata();
        const expectedFormat =
          asset.mimeType === 'image/jpeg'
            ? 'jpeg'
            : asset.mimeType === 'image/png'
              ? 'png'
              : 'webp';
        if (
          metadata.format !== expectedFormat ||
          !metadata.width ||
          !metadata.height ||
          (metadata.pages ?? 1) !== 1
        )
          throw new Error('Unsupported or invalid image');
        const outputs: {
          variant: AssetObjectVariant;
          versionId: string;
          width: number;
          height: number;
          sizeBytes: bigint;
        }[] = [];
        for (const [variant, dimension] of [
          ['thumbnail', 256],
          ['small', 768],
          ['medium', 1536],
        ] as const) {
          await context.checkpoint();
          const output = await sharp(bytes, {
            limitInputPixels: 40_000_000,
            failOn: 'error',
          })
            .rotate()
            .resize({
              width: dimension,
              height: dimension,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .webp()
            .toBuffer({ resolveWithObject: true });
          await context.checkpoint();
          const versionId = await this.storage.putDerivative(
            { ...ref, variant },
            output.data,
            'image/webp',
            context.signal,
          );
          outputs.push({
            variant,
            versionId,
            width: output.info.width,
            height: output.info.height,
            sizeBytes: BigInt(output.data.length),
          });
        }
        await context.checkpoint();
        await this.assertLease(tx, context, 'process');
        for (const output of outputs) {
          const fields = { ...output, mimeType: 'image/webp' };
          await tx.orm.public.AssetVariant.where({
            assetId: asset.id,
            variant: output.variant,
          }).upsert({
            create: { assetId: asset.id, ...fields },
            update: fields,
          });
        }
        await tx.orm.public.Asset.where({ id: asset.id }).update({
          status: 'READY',
          width: metadata.width,
          height: metadata.height,
          processingError: null,
          updatedAt: new Date(),
        });
      });
    } catch (error) {
      if (
        context.attemptNumber >= context.maxAttempts &&
        !context.signal.aborted
      ) {
        await context.checkpoint();
        await this.database.db.transaction(async (tx) => {
          const asset = await tx.orm.public.Asset.where({
            id: context.recordId,
          })
            .forNoKeyUpdate()
            .first();
          await this.assertLease(tx, context, 'process');
          if (
            asset &&
            !asset.deletedAt &&
            asset.processingJobId === context.jobId &&
            asset.status === 'PROCESSING'
          )
            await tx.orm.public.Asset.where({ id: asset.id }).update({
              status: 'FAILED',
              processingError: 'PROCESSING_FAILED',
              updatedAt: new Date(),
            });
        });
      }
      throw error;
    }
  }
  async cleanup(context: QueueHandlerContext): Promise<void> {
    await context.checkpoint();
    await this.database.db.transaction(async (tx) => {
      const asset = await tx.orm.public.Asset.where({ id: context.recordId })
        .forNoKeyUpdate()
        .first();
      if (
        !asset ||
        !asset.deletedAt ||
        asset.cleanupJobId !== context.jobId ||
        !asset.cleanupRunAt
      )
        throw new Error('Asset cleanup not ready');
      const due = await tx.execute(
        tx.raw
          .sql`UPDATE "public"."Asset" SET "updatedAt" = "updatedAt" WHERE "id" = ${context.recordId}::uuid AND "cleanupRunAt" <= clock_timestamp()`
          .affectedCount()
          .build(),
      );
      if (due.affectedRows !== 1) throw new Error('Asset cleanup not ready');
      for (const variant of [
        'original',
        'thumbnail',
        'small',
        'medium',
        'large',
      ] as const) {
        await context.checkpoint();
        await this.storage.deleteAllVersions(
          { brandId: asset.brandId, assetId: asset.id, variant },
          context.signal,
          () => context.checkpoint(),
        );
      }
      await context.checkpoint();
      await this.assertLease(tx, context, 'cleanup');
      await scheduleCleanup(tx, asset.id, 24);
    });
  }
}
