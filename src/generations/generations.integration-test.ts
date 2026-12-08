import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { DatabaseService } from '../core/database.service.js';
import { GenerationsService } from './generations.service.js';
import { GenerationsRepository } from './generations.repository.js';
const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('generation persistence on PostgreSQL', () => {
  it('authorizes polling, atomically requests cancellation and reconciles a cancelled worker', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(new AccountRepository(db));
    const brands = new BrandsService(new BrandsRepository(db));
    const service = new GenerationsService(
      new GenerationsRepository(db),
      brands,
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
      const brand = await brands.create(owner, { name: 'Generation test' });
      const post = await db.db.orm.public.Post.create({
        brandId: brand.id,
        hashtags: [],
        platforms: [],
      });
      const create = async (status: 'PENDING' | 'RUNNING') => {
        const id = randomUUID(),
          jobId = randomUUID();
        await db.db.orm.public.DurableJob.create({
          id: jobId,
          queue: 'ai',
          operation: 'generate',
          recordId: id,
          runAt: new Date(),
          status,
        });
        await db.db.orm.public.Generation.create({
          id,
          jobId,
          postId: post.id,
          brandId: brand.id,
          scope: 'COPY',
          stages: [{ name: 'COPYWRITING', status: 'PENDING' }],
        });
        return { id, jobId };
      };
      const pending = await create('PENDING');
      expect(await service.get(owner, pending.id)).toMatchObject({
        id: pending.id,
        status: 'QUEUED',
        stages: [{ name: 'COPYWRITING', status: 'PENDING' }],
      });
      await expect(service.get(outsider, pending.id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(service.cancel(outsider, pending.id)).rejects.toMatchObject({
        status: 404,
      });
      expect(await service.cancel(owner, pending.id)).toMatchObject({
        status: 'CANCELLED',
      });
      expect(
        (await db.db.orm.public.DurableJob.where({ id: pending.jobId }).first())
          ?.status,
      ).toBe('CANCELLED');
      const running = await create('RUNNING');
      expect(await service.cancel(owner, running.id)).toMatchObject({
        status: 'CANCELLATION_REQUESTED',
      });
      expect(
        (await db.db.orm.public.DurableJob.where({ id: running.jobId }).first())
          ?.status,
      ).toBe('CANCEL_REQUESTED');
      await db.db.orm.public.DurableJob.where({ id: running.jobId }).update({
        status: 'CANCELLED',
      });
      expect(await service.get(owner, running.id)).toMatchObject({
        status: 'CANCELLED',
      });
      expect(
        (await db.db.orm.public.Generation.where({ id: running.id }).first())
          ?.status,
      ).toBe('CANCELLED');
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
