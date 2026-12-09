import { describe, expect, it, vi } from 'vitest';
import { QueueWorkersLifecycle } from './queue-workers.js';

describe('BullMQ workers', () => {
  it('starts four workers with persistent Redis connections, dispatches jobs and closes on shutdown', async () => {
    const execution = { execute: vi.fn().mockResolvedValue(undefined) }; // skipcq: JS-W1042
    const close = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const factory = vi.fn().mockImplementation(() => ({ on: vi.fn(), close }));
    const workers = new QueueWorkersLifecycle(
      { getOrThrow: () => 'redis://localhost:6379/0' } as never,
      execution as never,
      factory as never,
    );
    await workers.onApplicationBootstrap();
    expect(factory.mock.calls.map(([name]) => name)).toEqual([
      'ai',
      'design',
      'assets',
      'publishing',
    ]);
    for (const [name, process, options] of factory.mock.calls) {
      expect(options).toMatchObject({
        maxRetriesPerRequest: null,
        enableOfflineQueue: true,
      });
      await process({ id: 'job' });
      expect(execution.execute).toHaveBeenCalledWith(name, { id: 'job' });
    }
    await workers.onApplicationShutdown();
    expect(close).toHaveBeenCalledTimes(4);
  });
  it('closes previously created workers if startup fails', async () => {
    const close = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const factory = vi
      .fn()
      .mockImplementationOnce(() => ({ on: vi.fn(), close }))
      .mockImplementationOnce(() => {
        throw new Error('startup failed');
      });
    const workers = new QueueWorkersLifecycle(
      { getOrThrow: () => 'redis://localhost:6379/0' } as never,
      {} as never,
      factory as never,
    );
    await expect(workers.onApplicationBootstrap()).rejects.toThrow(
      'startup failed',
    );
    expect(close).toHaveBeenCalledOnce();
  });
});
