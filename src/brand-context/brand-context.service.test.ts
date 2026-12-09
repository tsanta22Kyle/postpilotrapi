import { describe, expect, it, vi } from 'vitest';
import { BrandContextService } from './brand-context.service.js';

describe('brand context', () => {
  it('returns an empty context when the repository has no saved context', async () => {
    const updatedAt = new Date();
    const brands = {
      withAccess: (
        _subject: string,
        _brand: string,
        run: (tx: object, brand: object) => unknown,
      ) => run({}, { updatedAt }),
    };
    const contexts = { find: vi.fn().mockResolvedValue(null) };
    const service = new BrandContextService(brands as never, contexts as never);
    await expect(service.get('user', 'brand')).resolves.toMatchObject({
      brandId: 'brand',
      products: [],
      updatedAt,
    });
  });
});
