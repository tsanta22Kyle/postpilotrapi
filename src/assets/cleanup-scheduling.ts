import { randomUUID } from 'node:crypto';
import type { Transaction } from '../brands/brands.service.js';

/** Caller holds the Asset row lock. The generic queue recovery enqueues PENDING rows. */
export async function scheduleCleanup(
  tx: Transaction,
  assetId: string,
  delayHours: 1 | 24,
): Promise<void> {
  const id = randomUUID();
  await tx.execute(
    tx.raw
      .sql`INSERT INTO "public"."DurableJob" ("id", "queue", "operation", "recordId", "runAt", "status") VALUES (${id}::uuid, 'assets', 'cleanup', ${assetId}::uuid, clock_timestamp() + (${delayHours} * interval '1 hour'), 'PENDING')`
      .affectedCount()
      .build(),
  );
  const job = await tx.orm.public.DurableJob.where({ id }).first();
  if (!job) throw new Error('Cleanup job was not persisted');
  await tx.orm.public.Asset.where({ id: assetId }).update({
    cleanupJobId: id,
    cleanupRunAt: job.runAt,
    updatedAt: new Date(),
  });
}
