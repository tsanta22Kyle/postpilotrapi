import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { DatabaseService } from '../core/database.service.js';
import { parseUpdatePost } from '../posts/post-input.js';
import { PostsService } from '../posts/posts.service.js';
import { PostsRepository } from '../posts/posts.repository.js';
import { parsePlanningInput } from './planning-input.js';
import { PlanningService } from './planning.service.js';
import { PlanningRepository } from './planning.repository.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('campaign planning on PostgreSQL', () => {
  it('isolates campaigns, edits a draft and approves exactly once', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const accounts = new AccountService(new AccountRepository(db)),
      brands = new BrandsService(new BrandsRepository(db)),
      planning = new PlanningService(new PlanningRepository(db), brands),
      posts = new PostsService(new PostsRepository(db), brands);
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
      const brand = await brands.create(owner, { name: 'Planning brand' });
      const campaign = await db.db.orm.public.Campaign.create({
        brandId: brand.id,
        name: 'Campaign',
        objective: 'Awareness',
        targetAudience: [],
        platforms: ['X'],
        startDate: '2026-07-01',
        endDate: '2026-07-31',
      });
      const item = {
        topic: 'Release',
        objective: 'Awareness',
        platform: 'X',
        scheduledAt: '2026-07-04T10:00:00Z',
      };
      const invalid = parsePlanningInput({
        items: [{ ...item, platform: 'INSTAGRAM' }],
      });
      await expect(planning.save(owner, campaign.id, invalid)).rejects.toThrow(
        'outside the campaign',
      );
      const input = parsePlanningInput({
        items: [item, { ...item, topic: 'Update' }],
      });
      await expect(planning.save(outsider, campaign.id, input)).rejects.toThrow(
        'Campaign not found',
      );
      const draft = await planning.save(owner, campaign.id, input);
      expect(draft).toMatchObject({ campaignId: campaign.id, status: 'DRAFT' });
      expect(
        await db.db.orm.public.Post.where({ campaignId: campaign.id }).all(),
      ).toHaveLength(0);
      const id = draft.items[0].id;
      const edited = await planning.save(
        owner,
        campaign.id,
        parsePlanningInput({
          items: [
            { ...item, id, topic: 'Edited' },
            { ...item, topic: 'Second' },
          ],
        }),
      );
      expect(edited.items[0]).toMatchObject({ id, topic: 'Edited' });
      await expect(
        planning.save(
          owner,
          campaign.id,
          parsePlanningInput({ items: [{ ...item, id: randomUUID() }] }),
        ),
      ).rejects.toThrow('does not belong');
      const approvals = await Promise.all([
        planning.approve(owner, campaign.id),
        planning.approve(owner, campaign.id),
      ]);
      expect(approvals[0]).toMatchObject({ status: 'APPROVED' });
      expect(approvals[1].id).toBe(approvals[0].id);
      const persisted = await db.db.orm.public.Post.where({
        campaignId: campaign.id,
      }).all();
      expect(persisted).toHaveLength(2);
      expect(
        persisted.every(
          (post) =>
            post.status === 'PLANNED' &&
            post.postType === null &&
            post.format === null &&
            post.planningId === draft.id,
        ),
      ).toBe(true);
      expect(
        (await planning.get(owner, campaign.id)).items.every(
          (item) => item.postId === item.id,
        ),
      ).toBe(true);
      await expect(planning.save(owner, campaign.id, input)).rejects.toThrow(
        'cannot be edited',
      );
      await expect(
        posts.update(owner, id, parseUpdatePost({ status: 'DRAFT' })),
      ).rejects.toThrow('Post type and format are required');
      expect(
        await posts.update(
          owner,
          id,
          parseUpdatePost({
            status: 'DRAFT',
            postType: 'IMAGE',
            format: 'SQUARE',
          }),
        ),
      ).toMatchObject({ status: 'DRAFT', postType: 'IMAGE', format: 'SQUARE' });
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
