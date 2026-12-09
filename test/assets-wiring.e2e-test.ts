import { Test } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUEUE_STORE } from '../src/queues/queue.types.js';
import {
  QUEUE_HANDLERS,
  type QueueHandler,
} from '../src/queues/queue-execution.types.js';
import { QUEUE_WORKER_FACTORY } from '../src/queues/queue-workers.js';
import { AssetsCleanupRecovery } from '../src/assets/assets-cleanup-recovery.js';

describe('opt-in assets module wiring', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it('registers asset handlers before workers start without contacting real services', async () => {
    for (const [key, value] of Object.entries({
      ASSETS_ENABLED: 'true',
      REDIS_URL: 'redis://localhost:6379',
      B2_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com',
      B2_REGION: 'us-east-005',
      B2_BUCKET: 'test-bucket',
      B2_KEY_ID: 'test-key',
      B2_APPLICATION_KEY: 'test-secret',
    }))
      vi.stubEnv(key, value);
    const { AppModule } = await import('../src/app.module.js');
    const queue = {
      add: vi.fn(),
      getJob: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
    };
    const factory = vi.fn(() => ({
      on: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined), // skipcq: JS-W1042
    }));
    const builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(QUEUE_STORE)
      .useValue({ listRecoverable: vi.fn().mockResolvedValue([]) })
      .overrideProvider(QUEUE_WORKER_FACTORY)
      .useValue(factory);
    builder.overrideProvider(AssetsCleanupRecovery).useValue({});
    for (const name of ['ai', 'design', 'assets', 'publishing'])
      builder.overrideProvider(getQueueToken(name)).useValue(queue);
    const module = await builder.compile();
    const app = module.createNestApplication();
    await app.init();
    const handlers = app.get<QueueHandler[]>(QUEUE_HANDLERS);
    expect(
      handlers
        .filter((handler) => handler.queue === 'assets')
        .map((handler) => handler.operation)
        .sort(),
    ).toEqual(['cleanup', 'process']);
    expect(factory).toHaveBeenCalledTimes(4);
    await app.close();
  });
});
