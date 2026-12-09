import { describe, expect, it } from 'vitest';
import { BrandsService } from './brands.service.js';

describe('brand access', () => {
  it('rejects creation without a name before opening a transaction', async () => {
    const service = new BrandsService({} as never);
    await expect(service.create('user', {})).rejects.toThrow(
      'Invalid brand name',
    );
  });
  it('rejects an unknown account inside the transaction', async () => {
    const repository = {
      transaction: (run: (tx: object) => unknown) => run({}),
      // Match the asynchronous dependency contract. skipcq: JS-0116
      findActiveActorForUpdate: async () => null,
    };
    const service = new BrandsService(repository as never);
    await expect(service.list('unknown', undefined, 10)).rejects.toThrow(
      'Account not found',
    );
  });
});
