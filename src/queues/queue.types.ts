export const QUEUE_NAMES = ['ai', 'design', 'assets', 'publishing'] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];
export type DurableJobStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED'
  | 'SUCCEEDED'
  | 'FAILED';
export interface QueueIntent {
  id: string;
  queue: QueueName;
  operation: string;
  recordId: string;
  runAt: Date;
}
export interface DurableJob extends QueueIntent {
  status: DurableJobStatus;
}
export interface QueuePayload {
  jobId: string;
}

/**
 * PostgreSQL implementation required. reserve() is atomic, rejects any
 * existing ID with different fields and never resurrects a terminal job.
 * listRecoverable() returns only durable PENDING jobs. Cancellation must be
 * persisted atomically before it returns; consumers must check that state
 * before side effects and at cooperative cancellation points.
 */
export interface DurableJobStore {
  reserve(intent: QueueIntent): Promise<DurableJob>;
  /** Ordered by stable ascending job ID, exclusively after the supplied ID. */
  listRecoverable(limit: number, afterId?: string): Promise<DurableJob[]>;
  requestCancellation(id: string): Promise<DurableJob | null>;
}
export const QUEUE_STORE = Symbol('QUEUE_STORE');
