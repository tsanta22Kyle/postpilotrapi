import { describe, expect, it } from 'vitest';
import { AssetsProcessor } from './assets.processor.js';
import type { QueueHandler } from '../queues/queue-execution.types.js';

describe('asset worker registration', () => {
  it('registers process and cleanup handlers and refuses duplicate registrations', () => {
    const handlers: QueueHandler[] = [];
    const processor = new AssetsProcessor({} as never, {} as never, handlers);
    processor.onModuleInit();
    expect(handlers.map(({ queue, operation }) => [queue, operation])).toEqual([
      ['assets', 'process'],
      ['assets', 'cleanup'],
    ]);
    expect(() => processor.onModuleInit()).toThrow('Duplicate');
    expect(handlers).toHaveLength(2);
  });
});
