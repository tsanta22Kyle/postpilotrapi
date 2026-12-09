import {
  DynamicModule,
  Module,
  type ModuleMetadata,
  type Provider,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { QueueService } from './queue.service.js';
import { redisConnection } from './redis-config.js';
import { QUEUE_NAMES } from './queue.types.js';
import { QueueExecution } from './queue-execution.js';
import { QUEUE_HANDLERS } from './queue-execution.types.js';
import { QueueRecoveryLifecycle } from './queue-recovery.js';
import {
  createQueueWorker,
  QUEUE_WORKER_FACTORY,
  QueueWorkersLifecycle,
} from './queue-workers.js';

/** Supply a QUEUE_STORE provider backed by PostgreSQL before importing. */
@Module({})
// Nest dynamic modules use static registration methods. skipcq: JS-0327
export class QueuesModule {
  static register(
    store: Provider,
    imports: NonNullable<ModuleMetadata['imports']> = [],
  ): DynamicModule {
    return {
      module: QueuesModule,
      imports: [
        ...imports,
        BullModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            connection: redisConnection(config.getOrThrow<string>('REDIS_URL')),
          }),
        }),
        BullModule.registerQueue(...QUEUE_NAMES.map((name) => ({ name }))),
      ],
      providers: [
        store,
        QueueService,
        QueueExecution,
        QueueRecoveryLifecycle,
        QueueWorkersLifecycle,
        { provide: QUEUE_HANDLERS, useValue: [] },
        { provide: QUEUE_WORKER_FACTORY, useValue: createQueueWorker },
      ],
      exports: [QueueService, QUEUE_HANDLERS],
    };
  }
}
