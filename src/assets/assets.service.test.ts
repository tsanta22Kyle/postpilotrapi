import { describe, expect, it, vi } from 'vitest';
import { AssetsService } from './assets.service.js';

describe('asset access', () => {
  it('returns not found when the asset is absent', async () => {
    const brands = {
      withAccess: (
        _subject: string,
        _brand: string,
        run: (tx: object) => unknown,
      ) => run({}),
    };
    const repository = { lockAsset: vi.fn().mockResolvedValue(null) };
    const service = new AssetsService(
      brands as never,
      {} as never,
      {} as never,
      repository as never,
    );
    await expect(
      service.get('user', 'brand', 'bfb1cd4e-cd44-4556-839c-d2eeffb5ea96'),
    ).rejects.toThrow('Asset not found');
  });
});
