import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { AssetsWorkerRepository } from './assets-worker.repository.js';

/** A live cleanup intent must refer to this asset and remain actionable. */
function isActiveCleanupJob(
  job: {
    queue: string;
    operation: string;
    recordId: string;
    status: string;
  } | null,
  assetId: string,
): boolean {
  return Boolean(
    job &&
    job.queue === 'assets' &&
    job.operation === 'cleanup' &&
    job.recordId === assetId &&
    ['PENDING', 'RUNNING', 'CANCEL_REQUESTED'].includes(job.status),
  );
}

/** Recover tombstones whose last cleanup exhausted retries or lost its durable intent. */
@Injectable()
export class AssetsCleanupRecovery
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AssetsCleanupRecovery.name);
  private cursor?: string;
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  constructor(private readonly repository: AssetsWorkerRepository) {}
  /** Restore a missing cleanup intent for an asset already marked deleted. */
  // Preserve promise rejections for synchronous validation or storage errors. skipcq: JS-0116
  async recoverOne(assetId: string): Promise<boolean> {
    return this.repository.transaction(async (tx) => {
      const asset = await this.repository.lockAsset(tx, assetId);
      if (!asset?.deletedAt) return false;
      const job = asset.cleanupJobId
        ? await this.repository.findJob(tx, asset.cleanupJobId)
        : null;
      if (isActiveCleanupJob(job, asset.id)) return false;
      await this.repository.scheduleCleanup(tx, asset.id, 1);
      return true;
    });
  }
  /** Scan a bounded page of deleted assets for missing cleanup jobs. */
  private async scan(): Promise<void> {
    const rows = await this.repository.scanDeleted(this.cursor);
    for (const row of rows) {
      try {
        await this.recoverOne(row.id);
      } catch {
        this.logger.error('Asset cleanup recovery failed');
      }
    }
    this.cursor = rows.length === 100 ? rows.at(-1)?.id : undefined;
  }
  /** Avoid overlapping scans and log failures without stopping recovery. */
  private run(): void {
    if (this.inFlight) return;
    this.inFlight = this.scan()
      .catch(() => this.logger.error('Asset cleanup scan failed'))
      .finally(() => {
        this.inFlight = undefined;
      });
  }
  /** Start the periodic cleanup recovery scan. */
  onApplicationBootstrap(): void {
    this.run();
    this.timer = setInterval(() => this.run(), 30_000);
    this.timer.unref();
  }
  /** Stop future scans and await any scan already in progress. */
  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.inFlight;
  }
}
