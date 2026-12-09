import type { DurableJob, QueueName } from './queue.types.js';

/** All operations must use database time and compare both token and fence. */
export type JobClaim =
  | {
      kind: 'claimed';
      job: DurableJob;
      fence: bigint;
      attemptNumber: number;
      maxAttempts: number;
    }
  | { kind: 'terminal' }
  | { kind: 'busy' }
  | { kind: 'missing' };
export type LeaseCheck = 'ACTIVE' | 'CANCELLED' | 'LOST';

/**
 * Implementations must atomically claim a PENDING job (or an expired RUNNING
 * lease), increment a monotonic fence and durable attempt count, and use the
 * database clock. Never claim a cancelled or terminal job. Mark as FAILED
 * when the durable maximum attempts is reached. Every later operation uses a
 * conditional write on id, lease token, fence and an unexpired lease.
 * checkpoint extends the lease unless cancellation was requested. complete
 * may finish a RUNNING or CANCEL_REQUESTED job: a handler which already
 * performed its effect must be recorded as successful, not falsely cancelled.
 * Expired RUNNING jobs must also be scanned and requeued after Redis loss.
 */
export interface QueueExecutionStore {
  claim(
    id: string,
    queue: QueueName,
    token: string,
    leaseMs: number,
  ): Promise<JobClaim>;
  checkpoint(
    id: string,
    token: string,
    fence: bigint,
    leaseMs: number,
  ): Promise<LeaseCheck>;
  complete(id: string, token: string, fence: bigint): Promise<boolean>;
  fail(
    id: string,
    token: string,
    fence: bigint,
    terminal: boolean,
    errorCode: 'HANDLER_FAILED' | 'HANDLER_NOT_REGISTERED',
  ): Promise<boolean>;
  cancelClaim(id: string, token: string, fence: bigint): Promise<boolean>;
}

export interface QueueHandlerContext {
  readonly jobId: string;
  readonly recordId: string;
  readonly fence: bigint;
  readonly attemptNumber: number;
  readonly maxAttempts: number;
  readonly signal: AbortSignal;
  /** Call before irreversible side effects and at long-running checkpoints. */
  checkpoint(): Promise<void>;
}
export interface QueueHandler {
  readonly queue: QueueName;
  readonly operation: string;
  run(context: QueueHandlerContext): Promise<void>;
}
export const QUEUE_HANDLERS = Symbol('QUEUE_HANDLERS');
