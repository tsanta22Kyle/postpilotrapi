import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandKitRepository } from './brand-kit.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { DatabaseService } from '../core/database.service.js';
import { parseBrandKit } from './brand-kit-input.js';
import { BrandKitService } from './brand-kit.service.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('brand kits on PostgreSQL', () => {
  it('persists replacement, isolates brands and accepts only ready owned logos', async () => {
    const database = new DatabaseService({ getOrThrow: () => url } as never);
    const accounts = new AccountService(new AccountRepository(database));
    const brands = new BrandsService(new BrandsRepository(database));
    const kits = new BrandKitService(brands, new BrandKitRepository());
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
      const brand = await brands.create(owner, { name: 'Brand kit test' });
      const other = await brands.create(outsider, { name: 'Other brand' });
      const createAsset = (
        brandId: string,
        status: string,
        deletedAt: Date | null = null,
      ) =>
        database.db.orm.public.Asset.create({
          brandId,
          type: 'LOGO',
          filename: 'logo.png',
          mimeType: 'image/png',
          sizeBytes: 1n,
          status,
          uploadExpiresAt: new Date(),
          tags: [],
          processingJobId: randomUUID(),
          processingRunAt: new Date(),
          deletedAt,
        });
      const ready = await createAsset(brand.id, 'READY');
      const processing = await createAsset(brand.id, 'PROCESSING');
      const foreign = await createAsset(other.id, 'READY');
      const deleted = await createAsset(brand.id, 'READY', new Date());
      expect(await kits.get(owner, brand.id)).toMatchObject({
        colors: [],
        fonts: [],
        visualGuidelines: [],
      });
      for (const asset of [processing, foreign, deleted])
        await expect(
          kits.replace(
            owner,
            brand.id,
            parseBrandKit({ colors: [], fonts: [], logoAssetId: asset.id }),
          ),
        ).rejects.toThrow('Logo asset unavailable');
      await expect(kits.get(outsider, brand.id)).rejects.toThrow(
        'Brand not found',
      );
      await expect(
        kits.replace(
          outsider,
          brand.id,
          parseBrandKit({ colors: [], fonts: [] }),
        ),
      ).rejects.toThrow('Brand not found');
      const input = parseBrandKit({
        colors: [{ name: 'Primary', hex: '#ffffff' }],
        fonts: [{ family: 'Inter', role: 'BODY', weight: 400 }],
        logoAssetId: ready.id,
        visualGuidelines: ['Minimal'],
      });
      expect(await kits.replace(owner, brand.id, input)).toMatchObject({
        brandId: brand.id,
        logoAssetId: ready.id,
        colors: input.colors,
        fonts: input.fonts,
      });
      expect(
        await new BrandKitService(
          new BrandsService(new BrandsRepository(database)),
          new BrandKitRepository(),
        ).get(owner, brand.id),
      ).toMatchObject({ logoAssetId: ready.id, visualGuidelines: ['Minimal'] });
      await kits.replace(
        owner,
        brand.id,
        parseBrandKit({ colors: [], fonts: [] }),
      );
      const replaced = await kits.get(owner, brand.id);
      expect(replaced).toMatchObject({
        colors: [],
        fonts: [],
        visualGuidelines: [],
      });
      expect(replaced).not.toHaveProperty('logoAssetId');
      await kits.replace(owner, brand.id, input);
      await database.db.orm.public.Asset.where({ id: ready.id }).update({
        deletedAt: new Date(),
      });
      expect(await kits.get(owner, brand.id)).not.toHaveProperty('logoAssetId');
      const raceLogo = await createAsset(brand.id, 'READY');
      const raceInput = parseBrandKit({
        colors: [],
        fonts: [],
        logoAssetId: raceLogo.id,
      });
      let release!: () => void, notify!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const locked = new Promise<void>((resolve) => {
        notify = resolve;
      });
      const deletion = database.db.transaction(async (tx) => {
        await tx.orm.public.Brand.where({ id: brand.id })
          .forNoKeyUpdate()
          .first();
        notify();
        await gate;
        await tx.orm.public.Asset.where({ id: raceLogo.id }).update({
          deletedAt: new Date(),
        });
      });
      await locked;
      const attempt = kits.replace(owner, brand.id, raceInput).then(
        () => false,
        () => true,
      );
      release();
      await deletion;
      expect(await attempt).toBe(true);
    } finally {
      await database.onApplicationShutdown();
    }
  });
});
