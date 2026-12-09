import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { QueueService } from './queue.service.js';

const BATCH_SIZE = 100;
const INTERVAL_MS = 30_000;
/** Periodically recover durable jobs that need to be enqueued again. */
@Injectable()
export class QueueRecoveryLifecycle
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(QueueRecoveryLifecycle.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  constructor(private readonly queues: QueueService) {}
  /** Start recovery only when no previous reconciliation is running. */
  private run(): void {
    if (this.inFlight) return;
    this.inFlight = this.queues
      .reconcile(BATCH_SIZE)
      .then(() => undefined)
      .catch(() => this.logger.error('Background job reconciliation failed'))
      .finally(() => {
        this.inFlight = undefined;
      });
  }
  /** Schedule periodic durable job reconciliation. */
  onApplicationBootstrap(): void {
    this.run();
    this.timer = setInterval(() => this.run(), INTERVAL_MS);
    this.timer.unref();
  }
  /** Stop the timer and wait for in-flight reconciliation. */
  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.inFlight;
  }
}
