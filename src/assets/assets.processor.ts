import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import sharp from 'sharp';
import type { Transaction } from '../brands/brands.repository.js';
import { AssetsWorkerRepository } from './assets-worker.repository.js';
import {
  QUEUE_HANDLERS,
  type QueueHandler,
  type QueueHandlerContext,
} from '../queues/queue-execution.types.js';
import { MAX_ASSET_BYTES } from './asset-input.js';
import {
  B2Storage,
  type AssetObjectRef,
  type AssetObjectVariant,
} from './storage/b2-storage.js';

/** Read the original image without exceeding the declared or allowed size. */
async function readOriginalBytes(
  body: AsyncIterable<Uint8Array>,
  expectedSize: number,
  signal: AbortSignal,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of body) {
    if (signal.aborted) throw new Error('Asset job aborted');
    const buffer = Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_ASSET_BYTES || total > expectedSize)
      throw new Error('Original object too large');
    chunks.push(buffer);
  }
  if (total !== expectedSize) throw new Error('Original object size mismatch');
  return Buffer.concat(chunks, total);
}

/** Verify storage metadata and streaming support before reading an upload. */
function validateOriginalObject(
  source: { ContentLength?: number; ContentType?: string; Body?: unknown },
  expectedSize: number,
  expectedMimeType: string,
): void {
  if (
    source.ContentLength !== expectedSize ||
    source.ContentType !== expectedMimeType ||
    !source.Body ||
    typeof (source.Body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] !==
      'function'
  )
    throw new Error('Invalid original object');
}

/** Inspect image metadata and reject a format mismatch or an animated image. */
async function readImageDimensions(
  bytes: Buffer,
  mimeType: string,
): Promise<{ width: number; height: number }> {
  const metadata = await sharp(bytes, {
    limitInputPixels: 40_000_000,
    failOn: 'error',
  }).metadata();
  const expectedFormat =
    mimeType === 'image/jpeg'
      ? 'jpeg'
      : mimeType === 'image/png'
        ? 'png'
        : 'webp';
  if (
    metadata.format !== expectedFormat ||
    !metadata.width ||
    !metadata.height ||
    (metadata.pages ?? 1) !== 1
  )
    throw new Error('Unsupported or invalid image');
  return { width: metadata.width, height: metadata.height };
}

/** Confirm that a tombstone has a matching scheduled cleanup job. */
function hasCleanupIntent(
  asset: {
    deletedAt: Date | null;
    cleanupJobId: string | null;
    cleanupRunAt: Date | null;
  },
  jobId: string,
): boolean {
  return Boolean(
    asset.deletedAt && asset.cleanupJobId === jobId && asset.cleanupRunAt,
  );
}

/** Process and clean up assets under durable fenced job leases. */
@Injectable()
export class AssetsProcessor implements OnModuleInit {
  constructor(
    private readonly repository: AssetsWorkerRepository,
    private readonly storage: B2Storage,
    @Inject(QUEUE_HANDLERS) private readonly registry: QueueHandler[],
  ) {}
  /** Register asset handlers once and reject duplicate queue operations. */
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
  /** Expose the asset processing and cleanup queue handlers. */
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
  /** Verify the worker lease before committing asset changes. */
  private async assertLease(
    tx: Transaction,
    context: QueueHandlerContext,
    operation: string,
  ) {
    if (context.signal.aborted) throw new Error('Asset job lease lost');
    const valid = await this.repository.hasLease(tx, context, operation);
    if (!valid || context.signal.aborted)
      throw new Error('Asset job lease lost');
  }
  /** Render and store each required image variant before committing metadata. */
  private async createVariants(
    bytes: Buffer,
    ref: AssetObjectRef,
    context: QueueHandlerContext,
  ): Promise<
    Array<{
      variant: AssetObjectVariant;
      versionId: string;
      width: number;
      height: number;
      sizeBytes: bigint;
    }>
  > {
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
    return outputs;
  }

  /** Mark a failed asset only while this job still owns its processing lease. */
  private async markFinalProcessingFailure(
    context: QueueHandlerContext,
  ): Promise<void> {
    await context.checkpoint();
    await this.repository.transaction(async (tx) => {
      const asset = await this.repository.lockAsset(tx, context.recordId);
      await this.assertLease(tx, context, 'process');
      if (
        asset &&
        !asset.deletedAt &&
        asset.processingJobId === context.jobId &&
        asset.status === 'PROCESSING'
      )
        await this.repository.markFailed(tx, asset.id);
    });
  }

  /** Process the original asset under a fenced job lease. */
  async process(context: QueueHandlerContext): Promise<void> {
    try {
      await context.checkpoint();
      await this.repository.transaction(async (tx) => {
        const asset = await this.repository.lockAsset(tx, context.recordId);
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
        validateOriginalObject(source, Number(asset.sizeBytes), asset.mimeType);
        const bytes = await readOriginalBytes(
          source.Body as unknown as AsyncIterable<Uint8Array>,
          Number(asset.sizeBytes),
          context.signal,
        );
        await context.checkpoint();
        const metadata = await readImageDimensions(bytes, asset.mimeType);
        const outputs = await this.createVariants(bytes, ref, context);
        await context.checkpoint();
        await this.assertLease(tx, context, 'process');
        for (const output of outputs) {
          await this.repository.saveVariant(tx, asset.id, output);
        }
        await this.repository.markReady(
          tx,
          asset.id,
          metadata.width,
          metadata.height,
        );
      });
    } catch (error) {
      if (
        context.attemptNumber >= context.maxAttempts &&
        !context.signal.aborted
      )
        await this.markFinalProcessingFailure(context);
      throw error;
    }
  }
  /** Delete asset object versions only after cleanup becomes due. */
  async cleanup(context: QueueHandlerContext): Promise<void> {
    await context.checkpoint();
    await this.repository.transaction(async (tx) => {
      const asset = await this.repository.lockAsset(tx, context.recordId);
      if (!asset || !hasCleanupIntent(asset, context.jobId))
        throw new Error('Asset cleanup not ready');
      if (!(await this.repository.isCleanupDue(tx, context.recordId)))
        throw new Error('Asset cleanup not ready');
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
      await this.repository.scheduleCleanup(tx, asset.id, 24);
    });
  }
}
