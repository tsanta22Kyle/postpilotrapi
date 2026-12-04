import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../core/database.service.js';
import { AccountService } from '../account/account.service.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandContextService } from './brand-context.service.js';
import { parseContext } from './context-input.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('brand context on PostgreSQL', () => {
  it('persists a complete replacement and protects access by brand', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(db);
    const brands = new BrandsService(db);
    const contexts = new BrandContextService(brands);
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
      const brand = await brands.create(owner, { name: 'Context test' });
      expect(await contexts.get(owner, brand.id)).toMatchObject({
        brandId: brand.id,
        products: [],
        audience: [],
      });
      const initial = parseContext({
        audience: ['teams'],
        toneOfVoice: ['friendly'],
        objectives: ['growth'],
        products: ['one'],
      });
      await contexts.replace(owner, brand.id, initial);
      const afterReload = new BrandContextService(new BrandsService(db));
      expect(await afterReload.get(owner, brand.id)).toMatchObject({
        audience: ['teams'],
        products: ['one'],
      });
      await expect(contexts.get(outsider, brand.id)).rejects.toThrow(
        'Brand not found',
      );
      await expect(
        contexts.replace(outsider, brand.id, initial),
      ).rejects.toThrow('Brand not found');
      await contexts.replace(
        owner,
        brand.id,
        parseContext({ audience: ['new'], toneOfVoice: [], objectives: [] }),
      );
      expect(await contexts.get(owner, brand.id)).toMatchObject({
        audience: ['new'],
        products: [],
      });
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
