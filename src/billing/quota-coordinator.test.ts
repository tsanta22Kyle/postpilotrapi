import { describe, expect, it } from 'vitest';
import {
  QuotaCoordinator,
  type QuotaStore,
  type QuotaTransaction,
  type QuotaRecord,
} from './quota-coordinator.js';
import { parseBillingConfig } from './billing-policy.js';
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const config = parseBillingConfig({
  NODE_ENV: 'production',
  BILLING_PLAN_1_PRICE: '1',
  BILLING_PLAN_1_PLATFORM_LIMIT: '3',
  BILLING_PLAN_1_POST_LIMIT: '5',
  BILLING_PLAN_2_PRICE: '2',
  BILLING_PLAN_2_PLATFORM_LIMIT: '5',
  BILLING_PLAN_2_POST_LIMIT: '10',
  BILLING_PLAN_3_PRICE: '3',
  BILLING_PLAN_3_PLATFORM_LIMIT: 'unlimited',
  BILLING_PLAN_3_POST_LIMIT: 'unlimited',
});
class SerialStore implements QuotaStore {
  records = new Map<string, QuotaRecord>();
  now = new Date('2026-01-31T20:00:00Z');
  private tail = Promise.resolve();
  async transaction<T>(
    _accountId: string,
    callback: (tx: QuotaTransaction) => Promise<T>,
  ): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((r) => (release = r));
    await previous;
    const tx: QuotaTransaction = {
      now: () => this.now,
      // Match the asynchronous dependency contract. skipcq: JS-0116
      account: async () => ({
        plan: 'FREE',
        timezone: 'Indian/Antananarivo',
        platforms: ['FACEBOOK'],
      }),
      // Match the asynchronous dependency contract. skipcq: JS-0116
      records: async () =>
        [...this.records.values()].map((r) => structuredClone(r)),
      // Match the asynchronous dependency contract. skipcq: JS-0116
      save: async (record) => {
        this.records.set(record.postId, structuredClone(record));
      },
    };
    try {
      return await callback(tx);
    } finally {
      release();
    }
  }
}
describe('transactional quota coordinator', () => {
  it('serializes competing reservations and counts one post for multiple destinations', async () => {
    const store = new SerialStore(),
      quota = new QuotaCoordinator(config, store),
      user = id(1);
    const results = await Promise.allSettled(
      [2, 3, 4, 5].map((n) =>
        quota.reserve(user, id(n), [id(n + 10)], ['FACEBOOK'], false),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    await quota.reserve(user, id(2), [id(20)], ['FACEBOOK'], false);
    expect(store.records.get(id(2))?.destinations).toHaveLength(2);
  });
  it('retains unknown outcomes and releases only when all destinations conclusively fail', async () => {
    const store = new SerialStore(),
      quota = new QuotaCoordinator(config, store),
      user = id(1),
      post = id(2);
    await quota.reserve(user, post, [id(10), id(11)], ['FACEBOOK'], false);
    await quota.recordOutcome(user, post, id(10), 'UNKNOWN_OUTCOME');
    await quota.recordOutcome(user, post, id(11), 'FAILED');
    expect(store.records.get(post)?.state).toBe('RESERVED');
    await quota.recordOutcome(user, post, id(10), 'FAILED');
    expect(store.records.get(post)?.state).toBe('RELEASED');
  });
  it('freezes the first success in the user timezone and counts the post only once', async () => {
    const store = new SerialStore(),
      quota = new QuotaCoordinator(config, store),
      user = id(1),
      post = id(2);
    await quota.reserve(user, post, [id(10), id(11)], ['FACEBOOK'], false);
    store.now = new Date('2026-01-31T22:00:00Z');
    await quota.recordOutcome(user, post, id(10), 'SUCCESS', store.now);
    await quota.recordOutcome(user, post, id(11), 'SUCCESS', store.now);
    expect(store.records.get(post)).toMatchObject({
      state: 'CONSUMED',
      period: '2026-02',
      timezone: 'Indian/Antananarivo',
    });
  });
  it('carries outstanding holds across month boundaries and blocks free campaigns', async () => {
    const store = new SerialStore(),
      quota = new QuotaCoordinator(config, store),
      user = id(1);
    await quota.reserve(user, id(2), [id(10)], ['FACEBOOK'], false);
    store.now = new Date('2026-02-01T00:00:00Z');
    await quota.reserve(user, id(3), [id(11)], ['FACEBOOK'], false);
    await quota.reserve(user, id(4), [id(12)], ['FACEBOOK'], false);
    await expect(
      quota.reserve(user, id(5), [id(13)], ['FACEBOOK'], false),
    ).rejects.toThrow();
    await expect(
      quota.reserve(user, id(6), [id(14)], ['FACEBOOK'], true),
    ).rejects.toThrow();
  });
  it('bypasses quota and campaign limits outside production', async () => {
    const store = new SerialStore(),
      quota = new QuotaCoordinator(
        parseBillingConfig({ NODE_ENV: 'test' }),
        store,
      ),
      user = id(1);
    for (let n = 2; n < 7; n++)
      await quota.reserve(
        user,
        id(n),
        [id(n + 10)],
        ['INSTAGRAM', 'LINKEDIN'],
        true,
      );
    expect(store.records.size).toBe(5);
  });
  it('requires a trusted timestamp for successful outcomes', async () => {
    const store = new SerialStore(),
      quota = new QuotaCoordinator(config, store),
      user = id(1),
      post = id(2);
    await quota.reserve(user, post, [id(10)], ['FACEBOOK'], false);
    await expect(
      quota.recordOutcome(user, post, id(10), 'SUCCESS'),
    ).rejects.toThrow();
    await expect(
      quota.recordOutcome(
        user,
        post,
        id(10),
        'SUCCESS',
        new Date('2030-01-01T00:00:00Z'),
      ),
    ).rejects.toThrow();
    expect(store.records.get(post)?.state).toBe('RESERVED');
  });
});
