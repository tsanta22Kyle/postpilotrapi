import { describe, expect, it, vi } from 'vitest';
import { BrandKitService } from './brand-kit.service.js';

describe('brand kit logo selection', () => {
  it('rejects an unavailable logo before writing the kit', async () => {
    const upsert = vi.fn();
    const first = vi.fn().mockResolvedValue(null);
    const tx = {
      orm: {
        public: {
          Asset: {
            where: vi.fn().mockReturnValue({ forShare: () => ({ first }) }),
          },
          BrandKit: { where: () => ({ upsert }) },
        },
      },
    };
    const brand = { updatedAt: new Date() };
    const brands = {
      withAccess: (
        _subject: string,
        _id: string,
        cb: (tx: unknown, brand: unknown) => unknown,
      ) => cb(tx, brand),
    };
    const service = new BrandKitService(brands as never);
    await expect(
      service.replace('user', 'brand', {
        colors: [],
        fonts: [],
        visualGuidelines: [],
        logoAssetId: 'd3c46860-d740-48a8-bdaf-738fb712d496',
      }),
    ).rejects.toThrow('Logo asset unavailable');
    expect(upsert).not.toHaveBeenCalled();
    expect(tx.orm.public.Asset.where).toHaveBeenCalledWith({
      id: 'd3c46860-d740-48a8-bdaf-738fb712d496',
      brandId: 'brand',
      status: 'READY',
      deletedAt: null,
    });
  });
});
