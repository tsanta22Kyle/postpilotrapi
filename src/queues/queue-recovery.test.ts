import { describe, expect, it, vi } from 'vitest';
import { QueueRecoveryLifecycle } from './queue-recovery.js';

describe('durable queue reconciliation lifecycle', () => {
  it('runs bounded batches periodically and stops on shutdown', async () => {
    vi.useFakeTimers();
    try {
      const reconcile = vi.fn().mockResolvedValue(0);
      const recovery = new QueueRecoveryLifecycle({ reconcile } as never);
      recovery.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);
      expect(reconcile).toHaveBeenCalledWith(100);
      await vi.advanceTimersByTimeAsync(30000);
      expect(reconcile).toHaveBeenCalledTimes(2);
      await recovery.onApplicationShutdown();
      await vi.advanceTimersByTimeAsync(30000);
      expect(reconcile).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('does not overlap a previous reconciliation', async () => {
    vi.useFakeTimers();
    try {
      let release!: () => void;
      const blocked = new Promise<number>((resolve) => {
        release = () => resolve(0);
      });
      const reconcile = vi.fn().mockReturnValue(blocked);
      const recovery = new QueueRecoveryLifecycle({ reconcile } as never);
      recovery.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(60000);
      expect(reconcile).toHaveBeenCalledTimes(1);
      release();
      await recovery.onApplicationShutdown();
    } finally {
      vi.useRealTimers();
    }
  });
});
