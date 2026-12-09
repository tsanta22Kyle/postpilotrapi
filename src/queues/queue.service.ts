import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import {
  QUEUE_NAMES,
  QUEUE_STORE,
  type DurableJob,
  type DurableJobStore,
  type QueueIntent,
  type QueueName,
  type QueuePayload,
} from './queue.types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Check both durable job and referenced record identifiers. */
function hasValidIntentIds(intent: QueueIntent): boolean {
  return (
    typeof intent.id === 'string' &&
    UUID.test(intent.id) &&
    typeof intent.recordId === 'string' &&
    UUID.test(intent.recordId)
  );
}

/** Check the operation name and the time at which the job may run. */
function hasValidIntentOperation(intent: QueueIntent): boolean {
  return (
    QUEUE_NAMES.includes(intent.queue) &&
    typeof intent.operation === 'string' &&
    /^[a-z][a-z0-9-]{0,63}$/.test(intent.operation) &&
    intent.runAt instanceof Date &&
    Number.isFinite(intent.runAt.getTime())
  );
}

/** Coordinate durable job intents with queue scheduling and cancellation. */
@Injectable()
export class QueueService {
  private readonly queues: Record<QueueName, Queue<QueuePayload>>;
  private recoveryCursor?: string;
  constructor(
    @Inject(QUEUE_STORE) private readonly store: DurableJobStore,
    @InjectQueue('ai') ai: Queue<QueuePayload>,
    @InjectQueue('design') design: Queue<QueuePayload>,
    @InjectQueue('assets') assets: Queue<QueuePayload>,
    @InjectQueue('publishing') publishing: Queue<QueuePayload>,
  ) {
    this.queues = { ai, design, assets, publishing };
  }

  /** Validate an intent before reserving or enqueuing it. */
  private validate(intent: QueueIntent): void {
    if (
      !intent ||
      typeof intent !== 'object' ||
      Object.keys(intent).some(
        (key) =>
          !['id', 'queue', 'operation', 'recordId', 'runAt'].includes(key),
      ) ||
      !hasValidIntentIds(intent) ||
      !hasValidIntentOperation(intent)
    )
      throw new BadRequestException('Invalid queue intent');
  }

  /** Enqueue pending durable work without replacing active jobs. */
  private async enqueue(job: DurableJob): Promise<void> {
    if (job.status !== 'PENDING') return;
    this.validate({
      id: job.id,
      queue: job.queue,
      operation: job.operation,
      recordId: job.recordId,
      runAt: job.runAt,
    });
    const existing = await this.queues[job.queue].getJob(job.id);
    if (existing && ['failed', 'completed'].includes(await existing.getState()))
      await existing.remove();
    await this.queues[job.queue].add(
      'execute',
      { jobId: job.id },
      {
        jobId: job.id,
        delay: Math.max(0, job.runAt.getTime() - Date.now()),
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: false,
        removeOnFail: false,
      },
    );
  }

  /** Reserve a durable job before enqueueing its execution. */
  async schedule(intent: QueueIntent): Promise<DurableJob> {
    this.validate(intent);
    const job = await this.store.reserve(intent);
    await this.enqueue(job);
    return job;
  }

  /** Advance only after a full page so the next pass eventually restarts. */
  private advanceRecoveryCursor(jobs: DurableJob[], limit: number): void {
    this.recoveryCursor = jobs.length === limit ? jobs.at(-1)?.id : undefined;
  }

  /** Enqueue recoverable jobs and retain the position of a full page. */
  async reconcile(limit = 100): Promise<number> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
      throw new BadRequestException('Invalid reconciliation limit');
    const jobs = await this.store.listRecoverable(limit, this.recoveryCursor);
    let enqueued = 0;
    for (const job of jobs) {
      await this.enqueue(job);
      if (job.status === 'PENDING') enqueued++;
    }
    this.advanceRecoveryCursor(jobs, limit);
    return enqueued;
  }

  /** Remove a queued job only while BullMQ still considers it waiting. */
  private async removeWaitingJob(job: DurableJob): Promise<void> {
    const queued = await this.queues[job.queue].getJob(job.id);
    if (
      queued &&
      ['waiting', 'delayed', 'prioritized', 'waiting-children'].includes(
        await queued.getState(),
      )
    ) {
      try {
        await queued.remove();
      } catch (error) {
        if ((await queued.getState()) !== 'active') throw error;
      }
    }
  }

  /** Request durable cancellation before removing any waiting queue entry. */
  async cancel(id: string): Promise<DurableJob> {
    if (!UUID.test(id)) throw new BadRequestException('Invalid job ID');
    const job = await this.store.requestCancellation(id);
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== 'CANCEL_REQUESTED' && job.status !== 'CANCELLED')
      return job;
    await this.removeWaitingJob(job);
    return job;
  }
}
