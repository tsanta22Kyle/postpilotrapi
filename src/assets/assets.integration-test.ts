import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { DatabaseService } from '../core/database.service.js';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { AssetsService } from './assets.service.js';
import { AssetsRepository } from './assets.repository.js';
import { AssetsWorkerRepository } from './assets-worker.repository.js';
import { AssetsProcessor } from './assets.processor.js';
import { AssetsCleanupRecovery } from './assets-cleanup-recovery.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('assets on PostgreSQL', () => {
  it('generates real image variants only while the durable job retains its lease', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(new AccountRepository(db)),
      brands = new BrandsService(new BrandsRepository(db));
    const png = await sharp({
      create: { width: 4, height: 3, channels: 4, background: '#336699' },
    })
      .png()
      .toBuffer();
    const originalVersions = new Set(['v1']);
    const storage = {
      createUpload: vi.fn().mockResolvedValue({
        url: 'https://upload.invalid',
        method: 'PUT',
        headers: {},
        expiresIn: 300,
      }),
      head: vi.fn().mockResolvedValue({
        versionId: 'v1',
        sizeBytes: png.length,
        mimeType: 'image/png',
      }),
      // Mock the storage API as asynchronous. skipcq: JS-0116
      openRead: vi.fn().mockImplementation(async () => ({
        ContentLength: png.length,
        ContentType: 'image/png',
        Body: Readable.from([png]),
      })),
      putDerivative: vi.fn().mockImplementation(
        // Mock the storage API as asynchronous. skipcq: JS-0116
        async (ref: { variant: string }) => `version-${ref.variant}`,
      ),
      createReadUrl: vi.fn().mockImplementation(
        // Mock the storage API as asynchronous. skipcq: JS-0116
        async (_ref: unknown, version: string) =>
          `https://download.invalid/${version}`,
      ),
      deleteAllVersions: vi
        .fn()
        // Mock the storage API as asynchronous. skipcq: JS-0116
        .mockImplementation(async (ref: { variant: string }) => {
          if (ref.variant === 'original') originalVersions.clear();
        }),
    };
    const schedule = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const service = new AssetsService(
      brands,
      storage as never,
      { schedule } as never,
      new AssetsRepository(),
    );
    const processor = new AssetsProcessor(
      new AssetsWorkerRepository(db),
      storage as never,
      [],
    );
    const owner = randomUUID();
    try {
      await account.receive({
        eventId: randomUUID(),
        version: 1,
        type: 'identity.upsert',
        subject: owner,
        email: `${owner}@example.com`,
      });
      const brand = await brands.create(owner, { name: 'Image processing' });
      const created = await service.requestUpload(owner, brand.id, {
        filename: 'image.png',
        mimeType: 'image/png',
        type: 'IMAGE',
        sizeBytes: png.length,
      });
      await service.completeUpload(owner, brand.id, created.asset.id);
      const job = await db.db.orm.public.DurableJob.where({
        recordId: created.asset.id,
        operation: 'process',
      }).first();
      assert.ok(job);
      await db.db.orm.public.DurableJob.where({ id: job.id }).update({
        status: 'RUNNING',
        fence: 1n,
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
      const ctx = {
        jobId: job.id,
        recordId: created.asset.id,
        fence: 1n,
        attemptNumber: 1,
        maxAttempts: 5,
        signal: new AbortController().signal,
        checkpoint: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
      };
      await processor.process(ctx);
      const asset = await service.get(owner, brand.id, created.asset.id);
      expect(asset).toMatchObject({
        status: 'READY',
        width: 4,
        height: 3,
        url: 'https://download.invalid/v1',
        thumbnailUrl: 'https://download.invalid/version-thumbnail',
      });
      expect(storage.putDerivative).toHaveBeenCalledTimes(3);
      expect(
        await db.db.orm.public.AssetVariant.where({
          assetId: created.asset.id,
        }).all(),
      ).toHaveLength(3);
      const post = await db.db.orm.public.Post.create({
        brandId: brand.id,
        hashtags: [],
        platforms: [],
      });
      const relation = await db.db.orm.public.PostAsset.create({
        postId: post.id,
        assetId: created.asset.id,
        role: 'REFERENCE',
        sortOrder: 0,
      });
      await expect(
        service.remove(owner, brand.id, created.asset.id),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        (await service.get(owner, brand.id, created.asset.id)).status,
      ).toBe('READY');
      expect(
        await db.db.orm.public.DurableJob.where({
          recordId: created.asset.id,
          operation: 'cleanup',
        }).first(),
      ).toBeNull();
      await db.db.orm.public.PostAsset.where({ id: relation.id }).delete();
      await service.remove(owner, brand.id, created.asset.id);
      const cleanup = await db.db.orm.public.DurableJob.where({
        recordId: created.asset.id,
        operation: 'cleanup',
      }).first();
      assert.ok(cleanup);
      await db.db.orm.public.Asset.where({ id: created.asset.id }).update({
        cleanupRunAt: new Date(Date.now() - 1),
      });
      await db.db.orm.public.DurableJob.where({ id: cleanup.id }).update({
        status: 'RUNNING',
        fence: 2n,
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
      await processor.cleanup({ ...ctx, jobId: cleanup.id, fence: 2n });
      expect(storage.deleteAllVersions).toHaveBeenCalledTimes(5);
      expect(originalVersions.size).toBe(0);
      const tombstone = await db.db.orm.public.Asset.where({
        id: created.asset.id,
      }).first();
      assert.ok(tombstone?.cleanupJobId);
      expect(tombstone?.cleanupJobId).not.toBe(cleanup.id);
      const next = await db.db.orm.public.DurableJob.where({
        id: tombstone.cleanupJobId,
      }).first();
      assert.ok(next);
      expect(next).toMatchObject({
        status: 'PENDING',
        operation: 'cleanup',
        recordId: created.asset.id,
      });
      expect(next.runAt.getTime()).toBeGreaterThan(
        Date.now() + 23 * 60 * 60 * 1000,
      );
      originalVersions.add('late-upload');
      await db.db.orm.public.Asset.where({ id: created.asset.id }).update({
        cleanupRunAt: new Date(Date.now() - 1),
      });
      await db.db.orm.public.DurableJob.where({ id: next.id }).update({
        status: 'RUNNING',
        fence: 1n,
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
      await processor.cleanup({ ...ctx, jobId: next.id, fence: 1n });
      expect(originalVersions.size).toBe(0);
      expect(storage.deleteAllVersions).toHaveBeenCalledTimes(10);
      const secondTombstone = await db.db.orm.public.Asset.where({
        id: created.asset.id,
      }).first();
      assert.ok(secondTombstone?.cleanupJobId);
      const failedJob = secondTombstone.cleanupJobId;
      await db.db.orm.public.DurableJob.where({ id: failedJob }).update({
        status: 'FAILED',
      });
      const recovery = new AssetsCleanupRecovery(
        new AssetsWorkerRepository(db),
      );
      expect(await recovery.recoverOne(created.asset.id)).toBe(true);
      const recovered = await db.db.orm.public.Asset.where({
        id: created.asset.id,
      }).first();
      assert.ok(recovered?.cleanupJobId);
      expect(recovered.cleanupJobId).not.toBe(failedJob);
      const replacement = await db.db.orm.public.DurableJob.where({
        id: recovered.cleanupJobId,
      }).first();
      expect(replacement).toMatchObject({
        status: 'PENDING',
        queue: 'assets',
        operation: 'cleanup',
        recordId: created.asset.id,
      });
      expect(await recovery.recoverOne(created.asset.id)).toBe(false);
    } finally {
      await db.onApplicationShutdown();
    }
  });
  it('authorizes uploads, validates storage metadata, persists jobs and delays cleanup until signed PUT expiry', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(new AccountRepository(db)),
      brands = new BrandsService(new BrandsRepository(db));
    const storage = {
      createUpload: vi.fn().mockResolvedValue({
        url: 'https://upload.invalid/signed',
        method: 'PUT',
        headers: { 'content-type': 'image/png' },
        expiresIn: 300,
      }),
      head: vi.fn().mockResolvedValue(null),
      createReadUrl: vi.fn(),
    };
    const schedule = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const service = new AssetsService(
      brands,
      storage as never,
      { schedule } as never,
      new AssetsRepository(),
    );
    const owner = randomUUID(),
      outsider = randomUUID();
    try {
      for (const subject of [owner, outsider])
        await account.receive({
          eventId: randomUUID(),
          version: 1,
          type: 'identity.upsert',
          subject,
          email: `${subject}@example.com`,
        });
      const brand = await brands.create(owner, { name: 'Asset test' });
      const input = {
        filename: 'image.png',
        mimeType: 'image/png' as const,
        type: 'IMAGE' as const,
        sizeBytes: 5,
      };
      await expect(
        service.requestUpload(outsider, brand.id, input),
      ).rejects.toThrow('Brand not found');
      const created = await service.requestUpload(owner, brand.id, input);
      expect(created.asset).toMatchObject({
        status: 'UPLOADING',
        url: null,
        thumbnailUrl: null,
      });
      expect(JSON.stringify(created)).not.toContain('secret');
      await expect(
        service.get(outsider, brand.id, created.asset.id),
      ).rejects.toThrow('Brand not found');
      await expect(
        service.completeUpload(owner, brand.id, created.asset.id),
      ).rejects.toThrow('missing');
      storage.head.mockResolvedValue({
        versionId: 'v1',
        sizeBytes: 4,
        mimeType: 'image/png',
      });
      await expect(
        service.completeUpload(owner, brand.id, created.asset.id),
      ).rejects.toThrow('does not match');
      storage.head.mockResolvedValue({
        versionId: 'v1',
        sizeBytes: 5,
        mimeType: 'image/png',
      });
      expect(
        await service.completeUpload(owner, brand.id, created.asset.id),
      ).toMatchObject({ status: 'PROCESSING', url: null });
      const job = await db.db.orm.public.DurableJob.where({
        recordId: created.asset.id,
        operation: 'process',
      }).first();
      expect(job?.status).toBe('PENDING');
      await service.completeUpload(owner, brand.id, created.asset.id);
      expect(schedule).toHaveBeenCalledTimes(2);
      await db.db.orm.public.BrandKit.create({
        brandId: brand.id,
        logoAssetId: created.asset.id,
        colors: [],
        fonts: [],
        visualGuidelines: [],
      });
      await service.remove(owner, brand.id, created.asset.id);
      const kit = await db.db.orm.public.BrandKit.where({
        brandId: brand.id,
      }).first();
      expect(kit?.logoAssetId).toBeNull();
      await expect(
        service.get(owner, brand.id, created.asset.id),
      ).rejects.toThrow('Asset not found');
      const cleanup = await db.db.orm.public.DurableJob.where({
        recordId: created.asset.id,
        operation: 'cleanup',
      }).first();
      expect(cleanup?.runAt.getTime()).toBeGreaterThan(
        created.expiresAt.getTime(),
      );
      expect((await service.list(owner, brand.id, { limit: 20 })).data).toEqual(
        [],
      );
    } finally {
      await db.onApplicationShutdown();
    }
  });
  it('marks invalid image FAILED only on a final attempt with a valid lease', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(new AccountRepository(db)),
      brands = new BrandsService(new BrandsRepository(db));
    const bytes = Buffer.from('not-an-image');
    const storage = {
      createUpload: vi.fn().mockResolvedValue({
        url: 'https://upload.invalid',
        method: 'PUT',
        headers: {},
        expiresIn: 300,
      }),
      head: vi.fn().mockResolvedValue({
        versionId: 'v1',
        sizeBytes: bytes.length,
        mimeType: 'image/png',
      }),
      // Mock the storage API as asynchronous. skipcq: JS-0116
      openRead: vi.fn().mockImplementation(async () => ({
        ContentLength: bytes.length,
        ContentType: 'image/png',
        Body: Readable.from([bytes]),
      })),
      putDerivative: vi.fn(),
      createReadUrl: vi.fn(),
    };
    const service = new AssetsService(
      brands,
      storage as never,
      { schedule: vi.fn().mockResolvedValue(undefined) } as never, // skipcq: JS-W1042
      new AssetsRepository(),
    );
    const processor = new AssetsProcessor(
      new AssetsWorkerRepository(db),
      storage as never,
      [],
    );
    const subject = randomUUID();
    try {
      await account.receive({
        eventId: randomUUID(),
        version: 1,
        type: 'identity.upsert',
        subject,
        email: `${subject}@example.com`,
      });
      const brand = await brands.create(subject, {
        name: 'Invalid processing',
      });
      const upload = await service.requestUpload(subject, brand.id, {
        filename: 'bad.png',
        mimeType: 'image/png',
        type: 'IMAGE',
        sizeBytes: bytes.length,
      });
      await service.completeUpload(subject, brand.id, upload.asset.id);
      const job = await db.db.orm.public.DurableJob.where({
        recordId: upload.asset.id,
        operation: 'process',
      }).first();
      assert.ok(job);
      await db.db.orm.public.DurableJob.where({ id: job.id }).update({
        status: 'RUNNING',
        fence: 2n,
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
      const ctx = {
        jobId: job.id,
        recordId: upload.asset.id,
        fence: 1n,
        attemptNumber: 5,
        maxAttempts: 5,
        signal: new AbortController().signal,
        checkpoint: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
      };
      await expect(processor.process(ctx)).rejects.toThrow();
      expect(
        (await service.get(subject, brand.id, upload.asset.id)).status,
      ).toBe('PROCESSING');
      await db.db.orm.public.DurableJob.where({ id: job.id }).update({
        leaseExpiresAt: new Date('2000-01-01T00:00:00.000Z'),
      });
      await expect(processor.process({ ...ctx, fence: 2n })).rejects.toThrow();
      expect(
        (await service.get(subject, brand.id, upload.asset.id)).status,
      ).toBe('PROCESSING');
      await db.db.orm.public.DurableJob.where({ id: job.id }).update({
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
      await expect(processor.process({ ...ctx, fence: 2n })).rejects.toThrow();
      const failed = await service.get(subject, brand.id, upload.asset.id);
      expect(failed).toMatchObject({
        status: 'FAILED',
        url: null,
        thumbnailUrl: null,
      });
      expect(storage.putDerivative).not.toHaveBeenCalled();
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
