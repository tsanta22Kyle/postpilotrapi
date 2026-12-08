import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { AssetsService } from '../assets/assets.service.js';
import { AssetsRepository } from '../assets/assets.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { DatabaseService } from '../core/database.service.js';
import { PostsService } from '../posts/posts.service.js';
import { PostsRepository } from '../posts/posts.repository.js';
import { parseCreatePost, parseUpdatePost } from '../posts/post-input.js';
import { parseDesignInput } from './design-input.js';
import { DesignsService } from './designs.service.js';
import { DesignsRepository } from './designs.repository.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('design documents on PostgreSQL', () => {
  it('stores immutable versions, validates references and rejects stale concurrent saves', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const accounts = new AccountService(new AccountRepository(db)),
      brands = new BrandsService(new BrandsRepository(db)),
      posts = new PostsService(new PostsRepository(db), brands),
      designs = new DesignsService(new DesignsRepository(db), brands);
    const owner = randomUUID(),
      outsider = randomUUID();
    try {
      for (const subject of [owner, outsider])
        await accounts.receive({
          eventId: randomUUID(),
          version: 1,
          type: 'identity.upsert',
          subject,
          email: `${subject}@example.com`,
        });
      const brand = await brands.create(owner, { name: 'Design brand' }),
        foreignBrand = await brands.create(outsider, { name: 'Foreign brand' });
      const createAsset = (brandId: string, status: string) =>
        db.db.orm.public.Asset.create({
          brandId,
          type: 'IMAGE',
          filename: 'image.png',
          mimeType: 'image/png',
          sizeBytes: 1n,
          status,
          uploadExpiresAt: new Date(),
          tags: [],
          processingJobId: randomUUID(),
          processingRunAt: new Date(),
        });
      const asset = await createAsset(brand.id, 'READY'),
        foreign = await createAsset(foreignBrand.id, 'READY'),
        pending = await createAsset(brand.id, 'PROCESSING');
      const post = await posts.create(
        owner,
        parseCreatePost({
          brandId: brand.id,
          platforms: ['X'],
          postType: 'IMAGE',
          format: 'SQUARE',
          brief: 'A post for design',
        }),
      );
      const image = (id: string) => ({
        id: 'photo',
        type: 'IMAGE',
        name: 'Photo',
        visible: true,
        locked: false,
        zIndex: 0,
        properties: {},
        assetId: id,
      });
      const input = parseDesignInput({
        width: 1080,
        height: 1080,
        layers: [image(asset.id)],
      });
      await expect(designs.save(outsider, post.id, 0, input)).rejects.toThrow(
        'Post not found',
      );
      for (const unavailable of [foreign.id, pending.id])
        await expect(
          designs.save(
            owner,
            post.id,
            0,
            parseDesignInput({
              width: 1080,
              height: 1080,
              layers: [image(unavailable)],
            }),
          ),
        ).rejects.toThrow('Design asset unavailable');
      const first = await designs.save(owner, post.id, 0, input);
      expect(first).toMatchObject({
        postId: post.id,
        version: 1,
        width: 1080,
        layers: [image(asset.id)],
      });
      expect(await designs.get(owner, post.id)).toMatchObject({ version: 1 });
      await expect(
        designs.save(owner, post.id, 0, input),
      ).rejects.toMatchObject({ status: 412 });
      const attempts = await Promise.allSettled([
        designs.save(owner, post.id, 1, input),
        designs.save(owner, post.id, 1, input),
      ]);
      expect(
        attempts.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        attempts.filter((result) => result.status === 'rejected'),
      ).toHaveLength(1);
      expect(
        (
          await db.db.orm.public.DesignVersion.where({
            documentId: first.id,
          }).all()
        )
          .map((version) => version.version)
          .sort((a, b) => a - b),
      ).toEqual([1, 2]);
      await expect(
        new AssetsService(
          brands,
          {} as never,
          {} as never,
          new AssetsRepository(),
        ).remove(owner, brand.id, asset.id),
      ).rejects.toThrow('Asset is referenced by a post');
      await posts.update(
        owner,
        post.id,
        parseUpdatePost({ status: 'IN_REVIEW' }),
      );
      await posts.update(
        owner,
        post.id,
        parseUpdatePost({ status: 'APPROVED' }),
      );
      await expect(designs.save(owner, post.id, 2, input)).rejects.toThrow(
        'Post design cannot be modified',
      );
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
