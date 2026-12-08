import { describe, expect, it, vi } from 'vitest';
import { AssetsCleanupRecovery } from './assets-cleanup-recovery.js';

describe('asset cleanup recovery', () => {
  it('does not reschedule a missing asset', async () => {
    const repository = {
      transaction: (run: (tx: object) => unknown) => run({}),
      lockAsset: vi.fn().mockResolvedValue(null),
    };
    const recovery = new AssetsCleanupRecovery(repository as never);
    await expect(recovery.recoverOne('asset')).resolves.toBe(false);
  });
});
