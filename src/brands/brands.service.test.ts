import { describe, expect, it } from 'vitest';
import { BrandsService } from './brands.service.js';

describe('brand access', () => {
  it('rejects an unknown account inside the transaction', async () => {
    const repository = {
      transaction: (run: (tx: object) => unknown) => run({}),
      findActiveActorForUpdate: async () => null,
    };
    const service = new BrandsService(repository as never);
    await expect(service.list('unknown', undefined, 10)).rejects.toThrow(
      'Account not found',
    );
  });
});
