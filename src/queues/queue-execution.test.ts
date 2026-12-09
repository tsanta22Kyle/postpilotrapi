import { describe, expect, it, vi } from 'vitest';
import { UnrecoverableError } from 'bullmq';
import { QueueExecution } from './queue-execution.js';
import type {
  QueueExecutionStore,
  QueueHandler,
} from './queue-execution.types.js';

const id = 'd3c46860-d740-48a8-bdaf-738fb712d496';
const recordId = 'd3c46860-d740-48a8-bdaf-738fb712d497';
const durable = {
  id,
  queue: 'ai' as const,
  recordId,
  operation: 'generate-post',
  runAt: new Date(),
  status: 'RUNNING' as const,
};
const bullJob = { id, name: 'execute', data: { jobId: id } };
function setup(handler?: QueueHandler) {
  const store = {
    claim: vi.fn().mockResolvedValue({
      kind: 'claimed',
      job: durable,
      fence: 1n,
      attemptNumber: 1,
      maxAttempts: 5,
    }),
    checkpoint: vi.fn().mockResolvedValue('ACTIVE'),
    complete: vi.fn().mockResolvedValue(true),
    fail: vi.fn().mockResolvedValue(true),
    cancelClaim: vi.fn().mockResolvedValue(true),
  };
  return {
    store,
    execution: new QueueExecution(
      store as unknown as QueueExecutionStore,
      handler ? [handler] : [],
    ),
  };
}

describe('durable job execution', () => {
  it('marks success only after a matching handler finishes', async () => {
    const run = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const { store, execution } = setup({
      queue: 'ai',
      operation: 'generate-post',
      run,
    });
    await execution.execute('ai', bullJob as never);
    expect(run).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ attemptNumber: 1, maxAttempts: 5, fence: 1n }),
    );
    expect(store.complete).toHaveBeenCalledOnce();
    expect(store.fail).not.toHaveBeenCalled();
  });
  it('never treats a missing handler as success', async () => {
    const { store, execution } = setup();
    await expect(
      execution.execute('ai', bullJob as never),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(store.complete).not.toHaveBeenCalled();
    expect(store.fail).toHaveBeenCalledWith(
      id,
      expect.any(String),
      1n,
      true,
      'HANDLER_NOT_REGISTERED',
    );
  });
  it('acknowledges cancellation before invoking a handler', async () => {
    const run = vi.fn();
    const { store, execution } = setup({
      queue: 'ai',
      operation: 'generate-post',
      run,
    });
    store.checkpoint.mockResolvedValue('CANCELLED');
    await execution.execute('ai', bullJob as never);
    expect(run).not.toHaveBeenCalled();
    expect(store.cancelClaim).toHaveBeenCalledOnce();
    expect(store.complete).not.toHaveBeenCalled();
  });
  it('does not leak handler error details into the durable or Redis failure', async () => {
    const { store, execution } = setup({
      queue: 'ai',
      operation: 'generate-post',
      // Match the asynchronous dependency contract. skipcq: JS-0116
      run: async () => {
        throw new Error('secret-provider-token');
      },
    });
    await expect(execution.execute('ai', bullJob as never)).rejects.toThrow(
      'Background job failed',
    );
    expect(
      JSON.stringify(store.fail.mock.calls, (_, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    ).not.toContain('secret-provider-token');
  });
  it('sanitizes unrecoverable errors thrown by handlers and records failure', async () => {
    const { store, execution } = setup({
      queue: 'ai',
      operation: 'generate-post',
      // Match the asynchronous dependency contract. skipcq: JS-0116
      run: async () => {
        throw new UnrecoverableError('secret-provider-token');
      },
    });
    await expect(execution.execute('ai', bullJob as never)).rejects.toThrow(
      'Background job failed',
    );
    expect(store.fail).toHaveBeenCalledWith(
      id,
      expect.any(String),
      1n,
      false,
      'HANDLER_FAILED',
    );
  });
  it('does not leak store errors or reclassify a completed handler as a handler failure', async () => {
    const { store, execution } = setup({
      queue: 'ai',
      operation: 'generate-post',
      run: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
    });
    store.complete.mockRejectedValue(new Error('database-secret'));
    await expect(execution.execute('ai', bullJob as never)).rejects.toThrow(
      'Job state unavailable',
    );
    expect(store.fail).not.toHaveBeenCalled();
  });
  it('does not mutate durable state when its lease has been fenced out', async () => {
    const { store, execution } = setup({
      queue: 'ai',
      operation: 'generate-post',
      run: async (context) => {
        await context.checkpoint();
      },
    });
    store.checkpoint.mockResolvedValueOnce('ACTIVE').mockResolvedValue('LOST');
    await expect(execution.execute('ai', bullJob as never)).rejects.toThrow(
      'Job lease lost',
    );
    expect(store.complete).not.toHaveBeenCalled();
    expect(store.fail).not.toHaveBeenCalled();
    expect(store.cancelClaim).not.toHaveBeenCalled();
  });
  it('acknowledges cancellation when a running handler aborts cooperatively', async () => {
    vi.useFakeTimers();
    try {
      let notify!: () => void;
      const started = new Promise<void>((resolve) => {
        notify = resolve;
      });
      const { store, execution } = setup({
        queue: 'ai',
        operation: 'generate-post',
        // Match the asynchronous dependency contract. skipcq: JS-0116
        run: async (context) =>
          new Promise<void>((_resolve, reject) => {
            context.signal.addEventListener('abort', () =>
              reject(
                Object.assign(new Error('aborted'), { name: 'AbortError' }),
              ),
            );
            notify();
          }),
      });
      store.checkpoint
        .mockResolvedValueOnce('ACTIVE')
        .mockResolvedValue('CANCELLED');
      const processing = execution.execute('ai', bullJob as never);
      const outcome = processing.then(
        () => 'ok',
        (error) => error,
      );
      await started;
      await vi.advanceTimersByTimeAsync(15000);
      expect(await outcome).toBe('ok');
      expect(store.cancelClaim).toHaveBeenCalledOnce();
      expect(store.fail).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
