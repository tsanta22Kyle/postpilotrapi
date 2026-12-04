import { describe, expect, it } from 'vitest';
import { assertCanCancel, assertCanRetry } from './publication-policy.js';
describe('publication side-effect policy', () => {
  it('only cancels scheduled attempts before dispatch', () => {
    expect(() =>
      assertCanCancel({ status: 'SCHEDULED', effectStartedAt: null }),
    ).not.toThrow();
    expect(() =>
      assertCanCancel({ status: 'QUEUED', effectStartedAt: null }),
    ).toThrow();
    expect(() =>
      assertCanCancel({ status: 'SCHEDULED', effectStartedAt: new Date() }),
    ).toThrow();
  });
  it('never automatically retries an uncertain side effect', () => {
    expect(() =>
      assertCanRetry({
        status: 'FAILED',
        effectStartedAt: null,
        errorCode: 'REJECTED',
      }),
    ).not.toThrow();
    expect(() =>
      assertCanRetry({
        status: 'FAILED',
        effectStartedAt: new Date(),
        errorCode: 'UNKNOWN_OUTCOME',
      }),
    ).toThrow();
    expect(() =>
      assertCanRetry({
        status: 'PUBLISHED',
        effectStartedAt: null,
        errorCode: null,
      }),
    ).toThrow();
    expect(() =>
      assertCanRetry({
        status: 'FAILED',
        effectStartedAt: null,
        errorCode: 'UNKNOWN_OUTCOME',
      }),
    ).toThrow();
  });
});
