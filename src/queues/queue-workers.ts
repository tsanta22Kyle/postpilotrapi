import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';
import { QueueExecution } from './queue-execution.js';
import { redisConnection } from './redis-config.js';
import {
  QUEUE_NAMES,
  type QueueName,
  type QueuePayload,
} from './queue.types.js';

export interface QueueWorkerHandle {
  on(event: 'error', listener: (error: Error) => void): unknown;
  close(): Promise<void>;
}
export type QueueWorkerFactory = (
  queue: QueueName,
  process: (job: Job<QueuePayload>) => Promise<void>,
  connection: ConnectionOptions,
) => QueueWorkerHandle;
export const QUEUE_WORKER_FACTORY = Symbol('QUEUE_WORKER_FACTORY');
export const createQueueWorker: QueueWorkerFactory = (
  queue,
  process,
  connection,
) => new Worker<QueuePayload>(queue, process, { connection });

/** Dedicated Nest lifecycle provider; producers and workers must not share retry options. */
/** Own the lifecycle of configured background queue workers. */
@Injectable()
export class QueueWorkersLifecycle
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly workers: QueueWorkerHandle[] = [];
  private readonly logger = new Logger(QueueWorkersLifecycle.name);
  constructor(
    private readonly config: ConfigService,
    private readonly execution: QueueExecution,
    @Inject(QUEUE_WORKER_FACTORY) private readonly factory: QueueWorkerFactory,
  ) {}

  /** Start configured queue workers and attach error reporting. */
  async onApplicationBootstrap(): Promise<void> {
    const base = redisConnection(this.config.getOrThrow<string>('REDIS_URL'));
    const connection = {
      ...base,
      maxRetriesPerRequest: null,
      enableOfflineQueue: true,
    } as ConnectionOptions;
    try {
      for (const queue of QUEUE_NAMES) {
        const worker = this.factory(
          queue,
          (job) => this.execution.execute(queue, job),
          connection,
        );
        worker.on('error', () =>
          this.logger.error('Background queue worker connection error'),
        );
        this.workers.push(worker);
      }
    } catch (error) {
      await Promise.allSettled(this.workers.map((worker) => worker.close()));
      this.workers.length = 0;
      throw error;
    }
  }
  /** Close the workers started by this lifecycle. */
  async onApplicationShutdown(): Promise<void> {
    const workers = this.workers.splice(0);
    const results = await Promise.allSettled(
      workers.map((worker) => worker.close()),
    );
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('Failed to close background workers');
  }
}
