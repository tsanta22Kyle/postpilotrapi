import { describe, expect, it, vi } from 'vitest';
import { QueueService } from './queue.service.js';

const id = 'd3c46860-d740-48a8-bdaf-738fb712d496';
const recordId = 'd3c46860-d740-48a8-bdaf-738fb712d497';
const intent = {
  id,
  queue: 'ai' as const,
  operation: 'generate-post',
  recordId,
  runAt: new Date('2030-01-01T00:00:00Z'),
};

function setup() {
  const store = {
    reserve: vi.fn().mockResolvedValue({ ...intent, status: 'PENDING' }),
    listRecoverable: vi.fn().mockResolvedValue([]),
    requestCancellation: vi
      .fn()
      .mockResolvedValue({ ...intent, status: 'CANCEL_REQUESTED' }),
  };
  const queue = {
    add: vi.fn().mockResolvedValue({}),
    getJob: vi.fn().mockResolvedValue(null),
  };
  return {
    store,
    queue,
    service: new QueueService(
      store as never,
      queue as never,
      queue as never,
      queue as never,
      queue as never,
    ),
  };
}

describe('durable queue producer', () => {
  it('persists the scheduled job before enqueueing an identifier-only job', async () => {
    const { store, queue, service } = setup();
    await service.schedule(intent);
    expect(store.reserve.mock.invocationCallOrder[0]).toBeLessThan(
      queue.add.mock.invocationCallOrder[0],
    );
    expect(queue.add).toHaveBeenCalledWith(
      'execute',
      { jobId: id },
      expect.objectContaining({
        jobId: id,
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnFail: false,
      }),
    );
  });
  it('rejects identifiers and operations that could contain sensitive payloads', async () => {
    const { store, service } = setup();
    await expect(
      service.schedule({ ...intent, recordId: 'access-token' }),
    ).rejects.toThrow();
    await expect(
      service.schedule({ ...intent, operation: 'Bearer secret' }),
    ).rejects.toThrow();
    expect(store.reserve).not.toHaveBeenCalled();
  });
  it('can recover jobs committed before an enqueue failure', async () => {
    const { store, queue, service } = setup();
    queue.add.mockRejectedValueOnce(new Error('Redis down'));
    await expect(service.schedule(intent)).rejects.toThrow('Redis down');
    store.listRecoverable.mockResolvedValue([{ ...intent, status: 'PENDING' }]);
    expect(await service.reconcile(20)).toBe(1);
    expect(queue.add).toHaveBeenCalledTimes(2);
  });
  it('rotates reconciliation through pending jobs instead of starving later pages', async () => {
    const { store, service } = setup();
    const nextId = 'd3c46860-d740-48a8-bdaf-738fb712d499';
    store.listRecoverable
      .mockResolvedValueOnce([{ ...intent, status: 'PENDING' }])
      .mockResolvedValueOnce([{ ...intent, id: nextId, status: 'PENDING' }])
      .mockResolvedValueOnce([]);
    await service.reconcile(1);
    await service.reconcile(1);
    await service.reconcile(1);
    expect(store.listRecoverable.mock.calls).toEqual([
      [1, undefined],
      [1, id],
      [1, nextId],
    ]);
    await service.reconcile(1);
    expect(store.listRecoverable).toHaveBeenLastCalledWith(1, undefined); // skipcq: JS-W1042
  });
  it('replaces a terminal Redis job when PostgreSQL still marks it pending', async () => {
    const { store, queue, service } = setup();
    const remove = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    queue.getJob.mockResolvedValue({
      getState: vi.fn().mockResolvedValue('failed'),
      remove,
    });
    store.listRecoverable.mockResolvedValue([{ ...intent, status: 'PENDING' }]);
    await service.reconcile();
    expect(remove).toHaveBeenCalledOnce();
    expect(queue.add).toHaveBeenCalledOnce();
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
      queue.add.mock.invocationCallOrder[0],
    );
  });
  it('signals cancellation before removing waiting jobs', async () => {
    const { store, queue, service } = setup();
    const remove = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    queue.getJob.mockResolvedValue({
      getState: vi.fn().mockResolvedValue('delayed'),
      remove,
    });
    await service.cancel(id);
    expect(store.requestCancellation.mock.invocationCallOrder[0]).toBeLessThan(
      remove.mock.invocationCallOrder[0],
    );
  });
});
