import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { DatabaseService } from '../core/database.service.js';
import { PublicationsService } from './publications.service.js';
import { PublicationsRepository } from './publications.repository.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;

/** Remove only fixtures that were created before a test failed. */
async function cleanupFixtures(
  database: DatabaseService,
  ids: {
    publicationId?: string;
    jobId: string;
    accountId?: string;
    postId?: string;
    brandId?: string;
  },
): Promise<void> {
  if (ids.publicationId)
    await database.db.orm.public.Publication.where({
      id: ids.publicationId,
    }).delete();
  await database.db.orm.public.DurableJob.where({ id: ids.jobId }).deleteAll();
  if (ids.accountId)
    await database.db.orm.public.SocialAccount.where({
      id: ids.accountId,
    }).delete();
  if (ids.postId)
    await database.db.orm.public.Post.where({ id: ids.postId }).delete();
  if (ids.brandId) {
    await database.db.orm.public.BrandMembership.where({
      brandId: ids.brandId,
    }).deleteAll();
    await database.db.orm.public.Brand.where({ id: ids.brandId }).delete();
  }
  await database.onApplicationShutdown();
}

describe.skipIf(!url)('publications on PostgreSQL', () => {
  it('isolates brands and cancels an undispatched job atomically', async () => {
    const database = new DatabaseService({ getOrThrow: () => url } as never);
    const accounts = new AccountService(new AccountRepository(database)),
      brands = new BrandsService(new BrandsRepository(database)),
      publications = new PublicationsService(
        new PublicationsRepository(database),
        brands,
      );
    const owner = randomUUID(),
      stranger = randomUUID(),
      jobId = randomUUID();
    let publicationId: string | undefined,
      accountId: string | undefined,
      postId: string | undefined,
      brandId: string | undefined;
    try {
      for (const subject of [owner, stranger])
        await accounts.receive({
          eventId: randomUUID(),
          version: 1,
          type: 'identity.upsert',
          subject,
          email: `${subject}@example.com`,
        });
      const brand = await brands.create(owner, { name: 'Publication test' });
      brandId = brand.id;
      const post = await database.db.orm.public.Post.create({
        brandId,
        hashtags: [],
        platforms: ['X'],
        status: 'APPROVED',
      });
      postId = post.id;
      const account = await database.db.orm.public.SocialAccount.create({
        brandId,
        platform: 'X',
        providerAccountId: randomUUID(),
        displayName: 'Account',
        permissions: [],
        status: 'CONNECTED',
        tokenEncrypted: 'encrypted-fixture',
      });
      accountId = account.id;
      await database.db.orm.public.DurableJob.create({
        id: jobId,
        queue: 'publishing',
        operation: 'publish',
        recordId: randomUUID(),
        runAt: new Date(),
        status: 'BLOCKED',
      });
      const publication = await database.db.orm.public.Publication.create({
        postId,
        socialAccountId: accountId,
        scheduledAt: new Date(),
        jobId,
      });
      publicationId = publication.id;
      expect((await publications.list(owner, { brandId })).data).toHaveLength(
        1,
      );
      await expect(
        publications.get(stranger, publication.id),
      ).rejects.toThrow();
      await expect(
        publications.retry(stranger, publication.id),
      ).rejects.toThrow();
      await expect(publications.retry(owner, publication.id)).rejects.toThrow();
      await database.db.orm.public.Publication.where({
        id: publication.id,
      }).update({ status: 'FAILED', errorCode: 'UNKNOWN_OUTCOME' });
      await expect(publications.retry(owner, publication.id)).rejects.toThrow();
      await database.db.orm.public.Publication.where({
        id: publication.id,
      }).update({ status: 'SCHEDULED', errorCode: null });
      await publications.cancel(owner, publication.id);
      expect(await publications.get(owner, publication.id)).toMatchObject({
        status: 'CANCELLED',
      });
      expect(
        await database.db.orm.public.DurableJob.where({ id: jobId }).first(),
      ).toMatchObject({ status: 'CANCELLED' });
      await expect(
        publications.cancel(owner, publication.id),
      ).rejects.toThrow();
    } finally {
      await cleanupFixtures(database, {
        publicationId,
        jobId,
        accountId,
        postId,
        brandId,
      });
    }
  });
});
