import { Inject, Injectable } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import { randomUUID } from 'node:crypto';
import {
  QUEUE_STORE,
  type QueueName,
  type QueuePayload,
} from './queue.types.js';
import {
  QUEUE_HANDLERS,
  type QueueExecutionStore,
  type QueueHandler,
  type QueueHandlerContext,
} from './queue-execution.types.js';

class CancellationRequested extends Error {}
class LeaseLost extends Error {}
class HandlerUnavailable extends Error {}
class StateUnavailable extends Error {}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEASE_MS = 60_000;
const HEARTBEAT_MS = 15_000;

/** Check the queue envelope before accessing durable job state. */
function getValidatedJobId(job: Job<QueuePayload>): string {
  if (
    job.name !== 'execute' ||
    typeof job.id !== 'string' ||
    !UUID.test(job.id) ||
    !job.data ||
    job.data.jobId !== job.id ||
    Object.keys(job.data).some((key) => key !== 'jobId')
  )
    throw new UnrecoverableError('Invalid background job');
  return job.id;
}

/** Execute durable jobs while enforcing leases, cancellation and retries. */
@Injectable()
export class QueueExecution {
  constructor(
    @Inject(QUEUE_STORE) private readonly store: QueueExecutionStore,
    @Inject(QUEUE_HANDLERS) private readonly handlers: readonly QueueHandler[],
  ) {}

  /** Hide storage details when durable queue state cannot be accessed. */
  private async withAvailableState<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      throw new StateUnavailable();
    }
  }

  /** Finish cancellation only if this worker still owns the claim. */
  private async finishCancellation(
    jobId: string,
    token: string,
    fence: bigint,
  ): Promise<void> {
    let cancelled: boolean;
    try {
      cancelled = await this.withAvailableState(() =>
        this.store.cancelClaim(jobId, token, fence),
      );
    } catch {
      throw new Error('Job state unavailable');
    }
    if (!cancelled) throw new Error('Job lease lost');
  }

  /** Record failure and choose a retryable or terminal queue error. */
  private async finishFailure(
    jobId: string,
    token: string,
    fence: bigint,
    terminal: boolean,
  ): Promise<never> {
    let failed: boolean;
    try {
      failed = await this.withAvailableState(() =>
        this.store.fail(jobId, token, fence, terminal, 'HANDLER_FAILED'),
      );
    } catch {
      throw new Error('Job state unavailable');
    }
    if (!failed) throw new Error('Job lease lost');
    if (terminal) throw new UnrecoverableError('Background job failed');
    throw new Error('Background job failed');
  }

  /** Record cancellation or failure while rejecting work that has lost its lease. */
  private async handleFailure(
    error: unknown,
    claim: {
      jobId: string;
      token: string;
      fence: bigint;
      attemptNumber: number;
      maxAttempts: number;
      lost: boolean;
      cancellationObserved: boolean;
    },
  ): Promise<void> {
    const {
      jobId,
      token,
      fence,
      attemptNumber,
      maxAttempts,
      lost,
      cancellationObserved,
    } = claim;
    if (lost || error instanceof LeaseLost) throw new Error('Job lease lost');
    if (error instanceof StateUnavailable)
      throw new Error('Job state unavailable');
    if (
      error instanceof CancellationRequested ||
      (cancellationObserved &&
        error instanceof Error &&
        error.name === 'AbortError')
    ) {
      await this.finishCancellation(jobId, token, fence);
      return;
    }
    if (error instanceof HandlerUnavailable)
      throw new UnrecoverableError('Background job handler unavailable');
    const terminal = attemptNumber >= maxAttempts;
    return this.finishFailure(jobId, token, fence, terminal);
  }

  /** Claim, heartbeat and execute one durable job under a fenced lease. */
  async execute(queue: QueueName, job: Job<QueuePayload>): Promise<void> {
    const jobId = getValidatedJobId(job);
    const token = randomUUID();
    let claim;
    try {
      claim = await this.withAvailableState(() =>
        this.store.claim(jobId, queue, token, LEASE_MS),
      );
    } catch {
      throw new Error('Job state unavailable');
    }
    if (claim.kind === 'terminal') return;
    if (claim.kind === 'missing')
      throw new UnrecoverableError('Durable job unavailable');
    if (claim.kind === 'busy')
      throw new Error('Background job is already claimed');
    const { fence, attemptNumber, maxAttempts } = claim;
    const controller = new AbortController();
    let lost = false;
    let cancellationObserved = false;
    let heartbeat: Promise<void> | undefined;
    const checkpoint = async () => {
      if (lost) throw new LeaseLost();
      let status;
      try {
        status = await this.withAvailableState(() =>
          this.store.checkpoint(jobId, token, fence, LEASE_MS),
        );
      } catch {
        lost = true;
        controller.abort();
        throw new LeaseLost();
      }
      if (status === 'LOST') {
        lost = true;
        controller.abort();
        throw new LeaseLost();
      }
      if (status === 'CANCELLED') {
        cancellationObserved = true;
        controller.abort();
        throw new CancellationRequested();
      }
    };
    const timer = setInterval(() => {
      if (heartbeat || controller.signal.aborted) return;
      heartbeat = checkpoint()
        .catch((error) => {
          if (!(error instanceof CancellationRequested)) lost = true;
          controller.abort();
        })
        .finally(() => {
          heartbeat = undefined;
        });
    }, HEARTBEAT_MS);
    timer.unref();
    try {
      await checkpoint();
      const matches = this.handlers.filter(
        (handler) =>
          handler.queue === queue && handler.operation === claim.job.operation,
      );
      if (matches.length !== 1) {
        if (
          !(await this.withAvailableState(() =>
            this.store.fail(
              jobId,
              token,
              fence,
              true,
              'HANDLER_NOT_REGISTERED',
            ),
          ))
        )
          throw new LeaseLost();
        throw new HandlerUnavailable();
      }
      const context: QueueHandlerContext = {
        jobId,
        recordId: claim.job.recordId,
        fence,
        attemptNumber,
        maxAttempts,
        signal: controller.signal,
        checkpoint,
      };
      await matches[0].run(context);
      clearInterval(timer);
      if (heartbeat) await heartbeat;
      if (
        lost ||
        !(await this.withAvailableState(() =>
          this.store.complete(jobId, token, fence),
        ))
      )
        throw new LeaseLost();
    } catch (error) {
      clearInterval(timer);
      if (heartbeat) await heartbeat;
      await this.handleFailure(error, {
        jobId,
        token,
        fence,
        attemptNumber,
        maxAttempts,
        lost,
        cancellationObserved,
      });
    } finally {
      clearInterval(timer);
    }
  }
}
