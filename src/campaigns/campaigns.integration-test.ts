import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { DatabaseService } from '../core/database.service.js';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { CampaignsRepository } from './campaigns.repository.js';
import { CampaignsService } from './campaigns.service.js';
import { parseCampaignInput } from './campaign-input.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('campaigns on PostgreSQL', () => {
  it('creates, isolates, paginates, updates and archives campaigns', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(new AccountRepository(db));
    const brands = new BrandsService(new BrandsRepository(db));
    const campaigns = new CampaignsService(new CampaignsRepository(db), brands);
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
      const brand = await brands.create(owner, { name: 'Campaign brand' });
      const input = parseCampaignInput(
        {
          brandId: brand.id,
          name: 'Campaign one',
          objective: 'Reach',
          platforms: ['INSTAGRAM'],
          startDate: '2026-12-01',
          endDate: '2026-12-30',
        },
        true,
      );
      const first = await campaigns.create(owner, input);
      const second = await campaigns.create(owner, {
        ...input,
        name: 'Campaign two',
      });
      expect(first.status).toBe('DRAFT');
      const page = await campaigns.list(
        owner,
        brand.id,
        undefined,
        undefined,
        1,
      );
      expect(page.page.hasMore).toBe(true);
      assert.ok(page.page.nextCursor);
      const next = await campaigns.list(
        owner,
        brand.id,
        undefined,
        page.page.nextCursor,
        1,
      );
      expect(new Set([page.data[0].id, next.data[0].id])).toEqual(
        new Set([first.id, second.id]),
      );
      await expect(campaigns.get(outsider, first.id)).rejects.toThrow(
        'Campaign not found',
      );
      await expect(campaigns.get(outsider, randomUUID())).rejects.toThrow(
        'Campaign not found',
      );
      await expect(
        campaigns.list(outsider, brand.id, undefined, undefined, 20),
      ).rejects.toThrow('Brand not found');
      await expect(
        campaigns.update(owner, first.id, { startDate: '2027-01-01' }),
      ).rejects.toThrow('startDate');
      await expect(
        campaigns.update(owner, first.id, { brandId: brand.id }),
      ).rejects.toThrow('cannot be changed');
      expect(
        (await campaigns.update(owner, first.id, { name: 'Updated' })).name,
      ).toBe('Updated');
      expect(
        (
          await new CampaignsService(
            new CampaignsRepository(db),
            new BrandsService(new BrandsRepository(db)),
          ).get(owner, first.id)
        ).name,
      ).toBe('Updated');
      await campaigns.archive(owner, first.id);
      await expect(
        campaigns.update(owner, first.id, { name: 'No' }),
      ).rejects.toThrow('Archived');
      await expect(campaigns.archive(owner, first.id)).rejects.toThrow(
        'already archived',
      );
      expect(
        (
          await campaigns.list(owner, brand.id, undefined, undefined, 20)
        ).data.map((c) => c.id),
      ).not.toContain(first.id);
      expect(
        (
          await campaigns.list(owner, brand.id, 'ARCHIVED', undefined, 20)
        ).data.map((c) => c.id),
      ).toContain(first.id);
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
