import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../core/database.service.js';
import { PostgresJobStore } from './postgres-job-store.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('durable job store on PostgreSQL', () => {
  it('fences expired leases and refuses completion by an old worker', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const store = new PostgresJobStore(db);
    const intent = {
      id: randomUUID(),
      queue: 'ai' as const,
      operation: 'generate',
      recordId: randomUUID(),
      runAt: new Date('2026-12-04T00:00:00.000Z'),
    };
    const firstToken = randomUUID(),
      secondToken = randomUUID();
    try {
      await store.reserve(intent);
      expect(
        (await store.claim(intent.id, 'design', randomUUID(), 30000)).kind,
      ).toBe('missing');
      const first = await store.claim(intent.id, 'ai', firstToken, 30000);
      expect(first.kind).toBe('claimed');
      if (first.kind !== 'claimed') throw new Error('Expected claim');
      expect(
        (await store.claim(intent.id, 'ai', secondToken, 30000)).kind,
      ).toBe('busy');
      await db.db.orm.public.DurableJob.where({ id: intent.id }).update({
        leaseExpiresAt: new Date('2000-01-01T00:00:00Z'),
      });
      const second = await store.claim(intent.id, 'ai', secondToken, 30000);
      expect(second.kind).toBe('claimed');
      if (second.kind !== 'claimed') throw new Error('Expected reclaim');
      expect(second.fence).toBeGreaterThan(first.fence);
      expect(await store.complete(intent.id, firstToken, first.fence)).toBe(
        false,
      );
      expect(await store.complete(intent.id, secondToken, second.fence)).toBe(
        true,
      );
    } finally {
      await db.onApplicationShutdown();
    }
  });
  it('cooperatively acknowledges cancellation and persists retry attempts', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const store = new PostgresJobStore(db);
    const intent = {
      id: randomUUID(),
      queue: 'assets' as const,
      operation: 'process',
      recordId: randomUUID(),
      runAt: new Date('2026-12-04T00:00:00.000Z'),
    };
    try {
      await store.reserve(intent);
      const token = randomUUID();
      const first = await store.claim(intent.id, 'assets', token, 30000);
      if (first.kind !== 'claimed') throw new Error('Expected claim');
      expect(
        await store.fail(
          intent.id,
          token,
          first.fence,
          false,
          'HANDLER_FAILED',
        ),
      ).toBe(true);
      const retryToken = randomUUID();
      const retry = await store.claim(intent.id, 'assets', retryToken, 30000);
      if (retry.kind !== 'claimed') throw new Error('Expected retry');
      expect(retry.attemptNumber).toBe(2);
      expect((await store.requestCancellation(intent.id))?.status).toBe(
        'CANCEL_REQUESTED',
      );
      expect(
        await store.checkpoint(intent.id, retryToken, retry.fence, 30000),
      ).toBe('CANCELLED');
      expect(await store.cancelClaim(intent.id, retryToken, retry.fence)).toBe(
        true,
      );
      expect(
        (await store.claim(intent.id, 'assets', randomUUID(), 30000)).kind,
      ).toBe('terminal');
    } finally {
      await db.onApplicationShutdown();
    }
  });
  it('returns recoverable IDs in stable pages without repeating earlier IDs', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const store = new PostgresJobStore(db);
    try {
      for (let index = 0; index < 2; index++)
        await store.reserve({
          id: randomUUID(),
          queue: 'ai',
          operation: 'generate',
          recordId: randomUUID(),
          runAt: new Date('2026-12-04T00:00:00Z'),
        });
      const first = await store.listRecoverable(1);
      if (!first.length)
        throw new Error('Expected a pending job from integration tests');
      const second = await store.listRecoverable(1, first[0].id);
      if (second.length) expect(second[0].id > first[0].id).toBe(true);
    } finally {
      await db.onApplicationShutdown();
    }
  });
  it('reserves atomically, rejects conflicting reuse and records cancellation', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const store = new PostgresJobStore(db);
    const intent = {
      id: randomUUID(),
      queue: 'ai' as const,
      operation: 'generate',
      recordId: randomUUID(),
      runAt: new Date('2026-12-04T00:00:00.000Z'),
    };
    try {
      const results = await Promise.all([
        store.reserve(intent),
        store.reserve(intent),
      ]);
      expect(results.map((item) => item.id)).toEqual([intent.id, intent.id]);
      await expect(
        store.reserve({ ...intent, recordId: randomUUID() }),
      ).rejects.toThrow();
      expect(
        (await store.listRecoverable(1000)).some(
          (item) => item.id === intent.id,
        ),
      ).toBe(true);
      expect((await store.requestCancellation(intent.id))?.status).toBe(
        'CANCELLED',
      );
      expect((await store.reserve(intent)).status).toBe('CANCELLED');
      expect(
        (await store.listRecoverable(1000)).some(
          (item) => item.id === intent.id,
        ),
      ).toBe(false);
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
