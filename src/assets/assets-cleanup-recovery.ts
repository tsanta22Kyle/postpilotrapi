import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import { scheduleCleanup } from './cleanup-scheduling.js';

/** Recover tombstones whose last cleanup exhausted retries or lost its durable intent. */
@Injectable()
export class AssetsCleanupRecovery
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AssetsCleanupRecovery.name);
  private cursor?: string;
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  constructor(private readonly database: DatabaseService) {}
  async recoverOne(assetId: string): Promise<boolean> {
    return this.database.db.transaction(async (tx) => {
      const asset = await tx.orm.public.Asset.where({ id: assetId })
        .forNoKeyUpdate()
        .first();
      if (!asset?.deletedAt) return false;
      const job = asset.cleanupJobId
        ? await tx.orm.public.DurableJob.where({
            id: asset.cleanupJobId,
          }).first()
        : null;
      if (
        job &&
        job.queue === 'assets' &&
        job.operation === 'cleanup' &&
        job.recordId === asset.id &&
        ['PENDING', 'RUNNING', 'CANCEL_REQUESTED'].includes(job.status)
      )
        return false;
      await scheduleCleanup(tx, asset.id, 1);
      return true;
    });
  }
  private async scan(): Promise<void> {
    let query = this.database.db.orm.public.Asset.where((asset) =>
      asset.deletedAt.isNotNull(),
    );
    if (this.cursor) query = query.where((asset) => asset.id.gt(this.cursor!));
    const rows = await query
      .select('id')
      .orderBy((asset) => asset.id.asc())
      .limit(100)
      .all();
    for (const row of rows) {
      try {
        await this.recoverOne(row.id);
      } catch {
        this.logger.error('Asset cleanup recovery failed');
      }
    }
    this.cursor = rows.length === 100 ? rows.at(-1)?.id : undefined;
  }
  private run(): void {
    if (this.inFlight) return;
    this.inFlight = this.scan()
      .catch(() => this.logger.error('Asset cleanup scan failed'))
      .finally(() => {
        this.inFlight = undefined;
      });
  }
  onApplicationBootstrap(): void {
    this.run();
    this.timer = setInterval(() => this.run(), 30_000);
    this.timer.unref();
  }
  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.inFlight;
  }
}
