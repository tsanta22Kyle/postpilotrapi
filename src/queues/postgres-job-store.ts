import { ConflictException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type {
  DurableJob,
  DurableJobStore,
  DurableJobStatus,
  QueueIntent,
  QueueName,
} from './queue.types.js';
import type {
  JobClaim,
  LeaseCheck,
  QueueExecutionStore,
} from './queue-execution.types.js';

/** Ensure an existing idempotency key refers to the same job request. */
function assertMatchingIntent(
  row: { queue: string; operation: string; recordId: string; runAt: Date },
  intent: QueueIntent,
): void {
  if (
    row.queue !== intent.queue ||
    row.operation !== intent.operation ||
    row.recordId !== intent.recordId ||
    row.runAt.getTime() !== intent.runAt.getTime()
  )
    throw new ConflictException('Job ID already belongs to a different job');
}

/** Select the cancellation state without changing terminal jobs. */
function cancellationStatus(status: string): string {
  if (status === 'PENDING') return 'CANCELLED';
  if (status === 'RUNNING') return 'CANCEL_REQUESTED';
  return status;
}

/** Implement durable jobs and fenced lease transitions in PostgreSQL. */
@Injectable()
export class PostgresJobStore implements DurableJobStore, QueueExecutionStore {
  constructor(private readonly database: DatabaseService) {}
  /** Map a durable job record to the queue-facing representation. */
  private map(row: {
    id: string;
    queue: string;
    operation: string;
    recordId: string;
    runAt: Date;
    status: string;
  }): DurableJob {
    return {
      id: row.id,
      queue: row.queue as QueueName,
      operation: row.operation,
      recordId: row.recordId,
      runAt: row.runAt,
      status: row.status as DurableJobStatus,
    };
  }
  /** Reserve an idempotent durable job and reject conflicting reuse of its ID. */
  reserve(intent: QueueIntent): Promise<DurableJob> {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(
        tx.raw
          .sql`INSERT INTO "public"."DurableJob" ("id", "queue", "operation", "recordId", "runAt") VALUES (${intent.id}::uuid, ${intent.queue}, ${intent.operation}, ${intent.recordId}::uuid, ${intent.runAt.toISOString()}::timestamptz) ON CONFLICT ("id") DO NOTHING`
          .affectedCount()
          .build(),
      );
      const row = await tx.orm.public.DurableJob.where({ id: intent.id })
        .forNoKeyUpdate()
        .first();
      if (!row) throw new Error('Job reservation failed');
      assertMatchingIntent(row, intent);
      return this.map(row);
    });
  }
  /** Recover expired leases and list pending jobs in cursor order. */
  async listRecoverable(
    limit: number,
    afterId?: string,
  ): Promise<DurableJob[]> {
    await this.database.db.execute(
      this.database.db.raw
        .sql`UPDATE "public"."DurableJob" SET "status" = CASE WHEN "status" = 'CANCEL_REQUESTED' THEN 'CANCELLED' WHEN "attemptCount" >= "maxAttempts" THEN 'FAILED' ELSE 'PENDING' END, "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now() WHERE "status" IN ('RUNNING', 'CANCEL_REQUESTED') AND "leaseExpiresAt" <= now()`
        .affectedCount()
        .build(),
    );
    let query = this.database.db.orm.public.DurableJob.where({
      status: 'PENDING',
    });
    if (afterId) query = query.where((row) => row.id.gt(afterId));
    const rows = await query
      .orderBy((row) => row.id.asc())
      .limit(limit)
      .all();
    return rows.map((row) => this.map(row));
  }
  /** Claim an eligible job using a lease token and fencing counter. */
  // Preserve promise rejections for synchronous validation or storage errors. skipcq: JS-0116
  async claim(
    id: string,
    queue: QueueName,
    token: string,
    leaseMs: number,
  ): Promise<JobClaim> {
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 3600000)
      throw new Error('Invalid lease');
    return this.database.db.transaction(async (tx) => {
      const result = await tx.execute(
        tx.raw
          .sql`UPDATE "public"."DurableJob" SET "status" = 'RUNNING', "leaseToken" = ${token}::uuid, "leaseExpiresAt" = now() + (${leaseMs} * interval '1 millisecond'), "fence" = "fence" + 1, "attemptCount" = "attemptCount" + 1, "updatedAt" = now() WHERE "id" = ${id}::uuid AND "queue" = ${queue} AND "attemptCount" < "maxAttempts" AND (("status" = 'PENDING' AND "runAt" <= now()) OR ("status" = 'RUNNING' AND "leaseExpiresAt" <= now()))`
          .affectedCount()
          .build(),
      );
      const row = await tx.orm.public.DurableJob.where({ id })
        .forNoKeyUpdate()
        .first();
      if (!row) return { kind: 'missing' };
      if (result.affectedRows)
        return {
          kind: 'claimed',
          job: this.map(row),
          fence: row.fence,
          attemptNumber: row.attemptCount,
          maxAttempts: row.maxAttempts,
        };
      if (row.queue !== queue) return { kind: 'missing' };
      if (['CANCELLED', 'SUCCEEDED', 'FAILED'].includes(row.status))
        return { kind: 'terminal' };
      return { kind: 'busy' };
    });
  }
  /** Renew a valid lease or report cancellation or lease loss. */
  async checkpoint(
    id: string,
    token: string,
    fence: bigint,
    leaseMs: number,
  ): Promise<LeaseCheck> {
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 3600000)
      throw new Error('Invalid lease');
    const active = await this.database.db.execute(
      this.database.db.raw
        .sql`UPDATE "public"."DurableJob" SET "leaseExpiresAt" = now() + (${leaseMs} * interval '1 millisecond'), "updatedAt" = now() WHERE "id" = ${id}::uuid AND "status" = 'RUNNING' AND "leaseToken" = ${token}::uuid AND "fence" = ${fence.toString()}::bigint AND "leaseExpiresAt" > now()`
        .affectedCount()
        .build(),
    );
    if (active.affectedRows) return 'ACTIVE';
    const cancelled = await this.database.db.execute(
      this.database.db.raw
        .sql`UPDATE "public"."DurableJob" SET "updatedAt" = now() WHERE "id" = ${id}::uuid AND "status" = 'CANCEL_REQUESTED' AND "leaseToken" = ${token}::uuid AND "fence" = ${fence.toString()}::bigint AND "leaseExpiresAt" > now()`
        .affectedCount()
        .build(),
    );
    return cancelled.affectedRows ? 'CANCELLED' : 'LOST';
  }
  /** Complete a job only while the caller holds its valid fenced lease. */
  async complete(id: string, token: string, fence: bigint): Promise<boolean> {
    const result = await this.database.db.execute(
      this.database.db.raw
        .sql`UPDATE "public"."DurableJob" SET "status" = 'SUCCEEDED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now() WHERE "id" = ${id}::uuid AND "status" IN ('RUNNING', 'CANCEL_REQUESTED') AND "leaseToken" = ${token}::uuid AND "fence" = ${fence.toString()}::bigint AND "leaseExpiresAt" > now()`
        .affectedCount()
        .build(),
    );
    return Boolean(result.affectedRows);
  }
  /** Record a retryable or terminal failure under the active fenced lease. */
  async fail(
    id: string,
    token: string,
    fence: bigint,
    terminal: boolean,
    errorCode: 'HANDLER_FAILED' | 'HANDLER_NOT_REGISTERED',
  ): Promise<boolean> {
    const result = await this.database.db.execute(
      this.database.db.raw
        .sql`UPDATE "public"."DurableJob" SET "status" = CASE WHEN ${terminal} OR "attemptCount" >= "maxAttempts" THEN 'FAILED' ELSE 'PENDING' END, "errorCode" = ${errorCode}, "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now() WHERE "id" = ${id}::uuid AND "status" = 'RUNNING' AND "leaseToken" = ${token}::uuid AND "fence" = ${fence.toString()}::bigint AND "leaseExpiresAt" > now()`
        .affectedCount()
        .build(),
    );
    return Boolean(result.affectedRows);
  }
  /** Complete a cancellation only for the active fenced lease. */
  async cancelClaim(
    id: string,
    token: string,
    fence: bigint,
  ): Promise<boolean> {
    const result = await this.database.db.execute(
      this.database.db.raw
        .sql`UPDATE "public"."DurableJob" SET "status" = 'CANCELLED', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now() WHERE "id" = ${id}::uuid AND "status" = 'CANCEL_REQUESTED' AND "leaseToken" = ${token}::uuid AND "fence" = ${fence.toString()}::bigint AND "leaseExpiresAt" > now()`
        .affectedCount()
        .build(),
    );
    return Boolean(result.affectedRows);
  }
  /** Request cancellation while preserving terminal job states. */
  requestCancellation(id: string): Promise<DurableJob | null> {
    return this.database.db.transaction(async (tx) => {
      const row = await tx.orm.public.DurableJob.where({ id })
        .forNoKeyUpdate()
        .first();
      if (!row) return null;
      const status = cancellationStatus(row.status);
      if (status === row.status) return this.map(row);
      const updated = await tx.orm.public.DurableJob.where({ id }).update({
        status,
        updatedAt: new Date(),
      });
      return updated ? this.map(updated) : null;
    });
  }
}
