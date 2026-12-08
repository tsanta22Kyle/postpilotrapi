import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { DatabaseService } from '../core/database.service.js';
import {
  parseCreatePost,
  parsePostFilters,
  parseUpdatePost,
} from './post-input.js';
import { PostsService } from './posts.service.js';
import { PostsRepository } from './posts.repository.js';
import { DesignsService } from '../designs/designs.service.js';
import { DesignsRepository } from '../designs/designs.repository.js';
import { parseDesignInput } from '../designs/design-input.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('posts on PostgreSQL', () => {
  it('isolates brands, validates references and enforces lifecycle and filtering', async () => {
    const database = new DatabaseService({ getOrThrow: () => url } as never);
    const accounts = new AccountService(new AccountRepository(database)),
      brands = new BrandsService(new BrandsRepository(database)),
      posts = new PostsService(new PostsRepository(database), brands);
    const owner = randomUUID(),
      stranger = randomUUID(),
      admin = randomUUID();
    try {
      for (const subject of [owner, stranger, admin])
        await accounts.receive({
          eventId: randomUUID(),
          version: 1,
          type: 'identity.upsert',
          subject,
          email: `${subject}@example.com`,
        });
      await database.db.orm.public.BusinessUser.where({
        subject: admin,
      }).update({ role: 'ADMIN' });
      const brand = await brands.create(owner, { name: 'Post brand' }),
        other = await brands.create(stranger, { name: 'Other brand' });
      const campaign = await database.db.orm.public.Campaign.create({
        brandId: brand.id,
        name: 'Campaign',
        objective: 'Awareness',
        targetAudience: [],
        platforms: ['X'],
      });
      const foreignCampaign = await database.db.orm.public.Campaign.create({
        brandId: other.id,
        name: 'Foreign',
        objective: 'Awareness',
        targetAudience: [],
        platforms: ['X'],
      });
      const assetFor = (brandId: string, status: string) =>
        database.db.orm.public.Asset.create({
          brandId,
          type: 'IMAGE',
          filename: 'reference.png',
          mimeType: 'image/png',
          sizeBytes: 1n,
          status,
          uploadExpiresAt: new Date(),
          tags: [],
          processingJobId: randomUUID(),
          processingRunAt: new Date(),
        });
      const asset = await assetFor(brand.id, 'READY'),
        foreignAsset = await assetFor(other.id, 'READY'),
        pendingAsset = await assetFor(brand.id, 'PROCESSING');
      const input = {
        brandId: brand.id,
        campaignId: campaign.id,
        platforms: ['X'],
        postType: 'IMAGE',
        format: 'SQUARE',
        brief: 'A valid campaign brief',
        scheduledAt: '2026-02-01T12:00:00Z',
      };
      for (const invalid of [
        { ...input, campaignId: foreignCampaign.id },
        { ...input, referenceAssetIds: [foreignAsset.id] },
        { ...input, referenceAssetIds: [pendingAsset.id] },
      ])
        await expect(
          posts.create(owner, parseCreatePost(invalid)),
        ).rejects.toThrow();
      const first = await posts.create(
        owner,
        parseCreatePost({ ...input, referenceAssetIds: [asset.id] }),
      );
      const second = await posts.create(
        owner,
        parseCreatePost({ ...input, scheduledAt: '2026-02-02T12:00:00Z' }),
      );
      expect(first).toMatchObject({
        brandId: brand.id,
        campaignId: campaign.id,
        status: 'DRAFT',
        hashtags: [],
      });
      const design = await new DesignsService(
        new DesignsRepository(database),
        brands,
      ).save(
        owner,
        first.id,
        0,
        parseDesignInput({ width: 100, height: 100, layers: [] }),
      );
      expect((await posts.get(owner, first.id)).latestDesignId).toBe(design.id);
      expect(
        (
          await posts.list(owner, parsePostFilters({ brandId: brand.id }))
        ).data.find((item) => item.id === first.id)?.latestDesignId,
      ).toBe(design.id);
      expect(
        await database.db.orm.public.PostAsset.where({
          postId: first.id,
          assetId: asset.id,
        }).first(),
      ).toMatchObject({ role: 'REFERENCE' });
      await expect(posts.get(stranger, first.id)).rejects.toThrow(
        'Post not found',
      );
      expect((await posts.get(admin, first.id)).id).toBe(first.id);
      await expect(
        posts.update(
          stranger,
          first.id,
          parseUpdatePost({ title: 'Intrusion' }),
        ),
      ).rejects.toThrow('Post not found');
      await expect(
        posts.update(owner, first.id, parseUpdatePost({ status: 'APPROVED' })),
      ).rejects.toThrow('Invalid post status transition');
      const filters = parsePostFilters({
        brandId: brand.id,
        campaignId: campaign.id,
        from: '2026-02-01T00:00:00Z',
        to: '2026-02-02T00:00:00Z',
      });
      expect(
        (await posts.list(owner, filters)).data.map((item) => item.id),
      ).toEqual([first.id]);
      const page = await posts.list(
        owner,
        parsePostFilters({ brandId: brand.id, limit: '1' }),
      );
      expect(page.page.hasMore).toBe(true);
      const next = await posts.list(
        owner,
        parsePostFilters({
          brandId: brand.id,
          limit: '1',
          cursor: page.page.nextCursor,
        }),
      );
      expect(new Set([page.data[0].id, next.data[0].id])).toEqual(
        new Set([first.id, second.id]),
      );
      await posts.update(
        owner,
        first.id,
        parseUpdatePost({ status: 'IN_REVIEW', caption: 'Review copy' }),
      );
      await posts.update(
        owner,
        first.id,
        parseUpdatePost({ status: 'APPROVED' }),
      );
      await expect(
        posts.update(owner, first.id, parseUpdatePost({ caption: 'Changed' })),
      ).rejects.toThrow('Return the post to draft or review');
      await expect(posts.delete(owner, first.id)).rejects.toThrow(
        'Only draft posts',
      );
      await posts.update(
        owner,
        first.id,
        parseUpdatePost({ status: 'DRAFT', caption: 'Changed' }),
      );
      await posts.delete(owner, first.id);
      await expect(posts.get(owner, first.id)).rejects.toThrow(
        'Post not found',
      );
    } finally {
      await database.onApplicationShutdown();
    }
  });
});
