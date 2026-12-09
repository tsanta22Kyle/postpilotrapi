import { ConflictException } from '@nestjs/common';
type Attempt = {
  status: string;
  effectStartedAt: Date | null;
  errorCode?: string | null;
};
/** Caller must hold the publication row lock through the state transition. */
export function assertCanCancel(attempt: Attempt): void {
  if (attempt.status !== 'SCHEDULED' || attempt.effectStartedAt)
    throw new ConflictException('Publication cannot be cancelled');
}
/** The caller must revalidate approval, account, options, quota and media atomically. */
export function assertCanRetry(attempt: Attempt): void {
  if (
    attempt.status !== 'FAILED' ||
    attempt.effectStartedAt ||
    attempt.errorCode === 'UNKNOWN_OUTCOME'
  )
    throw new ConflictException('Publication cannot be retried safely');
}
