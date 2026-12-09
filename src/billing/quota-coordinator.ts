import {
  canCreateCampaign,
  canUsePlatforms,
  canUsePosts,
  freezeFirstSuccess,
  type BillingConfig,
  type BillingPlanCode,
} from './billing-policy.js';
export type DestinationState =
  'PENDING' | 'FAILED' | 'CANCELLED' | 'UNKNOWN_OUTCOME' | 'SUCCESS';
export type QuotaRecord = {
  accountId: string;
  postId: string;
  state: 'RESERVED' | 'CONSUMED' | 'RELEASED';
  period: string | null;
  timezone: string | null;
  destinations: Array<{ id: string; state: DestinationState }>;
};
export interface QuotaTransaction {
  /** Database clock sampled inside the account-serialized transaction. */
  now(): Date;
  account(): Promise<{
    plan: BillingPlanCode;
    timezone: string;
    platforms: string[];
  }>;
  /** All account records, including reservations from earlier months. */
  records(): Promise<QuotaRecord[]>;
  save(record: QuotaRecord): Promise<void>;
}
/** All callbacks for one account must serialize across every process and commit/roll back atomically. */
export interface QuotaStore {
  transaction<T>(
    accountId: string,
    operation: (tx: QuotaTransaction) => Promise<T>,
  ): Promise<T>;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Validate and normalize an account, post or destination identifier. */
function id(value: string): string {
  if (typeof value !== 'string' || !uuid.test(value))
    throw new Error('Invalid quota identifier');
  return value.toLowerCase();
}
/** Reject a quota decision that does not meet its required condition. */
function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

/** Reject records belonging to a different account before using quota data. */
function assertAccountIsolation(rows: QuotaRecord[], accountId: string): void {
  if (rows.some((row) => row.accountId !== accountId))
    throw new Error('Invalid quota store isolation');
}

/** Include current reservations and posts already consumed in this month. */
function occupiedPostIds(rows: QuotaRecord[], period: string): string[] {
  return rows
    .filter(
      (row) =>
        row.state === 'RESERVED' ||
        (row.state === 'CONSUMED' && row.period === period),
    )
    .map((row) => row.postId);
}

/** Require a success timestamp only for successful publication outcomes. */
function validateOutcome(
  outcome: Exclude<DestinationState, 'PENDING'>,
  succeededAt?: Date,
): void {
  if (!['FAILED', 'CANCELLED', 'UNKNOWN_OUTCOME', 'SUCCESS'].includes(outcome))
    throw new Error('Invalid outcome');
  if (
    outcome === 'SUCCESS' &&
    (!(succeededAt instanceof Date) || !Number.isFinite(succeededAt.getTime()))
  )
    throw new Error('Success time required');
  if (outcome !== 'SUCCESS' && succeededAt !== undefined)
    throw new Error('Unexpected success time');
}

/** Reject invalid or unsafe transitions for a destination outcome. */
function validateOutcomeTransition(
  previous: DestinationState,
  outcome: Exclude<DestinationState, 'PENDING'>,
): void {
  if (
    !['PENDING', 'UNKNOWN_OUTCOME'].includes(previous) ||
    (previous === 'UNKNOWN_OUTCOME' && outcome === 'CANCELLED')
  )
    throw new Error('Invalid outcome transition');
}

/** Add pending destinations without reopening a completed publication. */
function addPendingDestinations(
  record: QuotaRecord,
  destinationIds: string[],
): void {
  for (const destinationId of destinationIds) {
    const existing = record.destinations.find(
      (destination) => destination.id === destinationId,
    );
    if (existing && existing.state !== 'PENDING')
      throw new Error('Publication already completed');
    if (!existing)
      record.destinations.push({ id: destinationId, state: 'PENDING' });
  }
}
/** Not wired: this requires an actual serializing durable store and trusted worker outcomes. */
export class QuotaCoordinator {
  constructor(
    private readonly config: BillingConfig,
    private readonly store: QuotaStore,
  ) {}

  /** Freeze the billing month when the first destination succeeds. */
  private async consumeFirstSuccess(
    tx: QuotaTransaction,
    record: QuotaRecord,
    postId: string,
    succeededAt?: Date,
  ): Promise<void> {
    if (!succeededAt) throw new Error('Success time required');
    if (record.state !== 'RESERVED')
      throw new Error('Quota reservation released');
    const account = await tx.account();
    const frozen = freezeFirstSuccess(postId, succeededAt, account.timezone);
    record.state = 'CONSUMED';
    record.period = frozen.period;
    record.timezone = frozen.timeZone;
  }
  /** Reserve account-wide quota atomically for the selected destinations. */
  async reserve(
    accountId: string,
    postId: string,
    destinationIds: string[],
    platforms: string[],
    campaign: boolean,
  ): Promise<void> {
    accountId = id(accountId);
    postId = id(postId);
    if (
      !Array.isArray(destinationIds) ||
      !destinationIds.length ||
      destinationIds.length > 100 ||
      typeof campaign !== 'boolean'
    )
      throw new Error('Invalid quota reservation');
    const ids = destinationIds.map(id);
    if (new Set(ids).size !== ids.length)
      throw new Error('Duplicate publication');
    await this.store.transaction(accountId, async (tx) => {
      const account = await tx.account(),
        rows = await tx.records();
      assertAccountIsolation(rows, accountId);
      const period = freezeFirstSuccess(
        postId,
        tx.now(),
        account.timezone,
      ).period;
      const existing = rows.find((row) => row.postId === postId);
      check(
        !campaign || canCreateCampaign(this.config, account.plan).allowed,
        'Campaigns are not included',
      );
      check(
        canUsePlatforms(this.config, account.plan, account.platforms, platforms)
          .allowed,
        'Platform limit reached',
      );
      const occupied = occupiedPostIds(rows, period);
      if (existing?.state !== 'CONSUMED')
        check(
          canUsePosts(this.config, account.plan, occupied, [postId]).allowed,
          'Monthly post limit reached',
        );
      const record: QuotaRecord = existing ?? {
        accountId,
        postId,
        state: 'RESERVED',
        period: null,
        timezone: null,
        destinations: [],
      };
      addPendingDestinations(record, ids);
      if (record.state === 'RELEASED') record.state = 'RESERVED';
      await tx.save(record);
    });
  }
  /** Record a destination outcome and reconcile the post quota reservation. */
  async recordOutcome(
    accountId: string,
    postId: string,
    destinationId: string,
    outcome: Exclude<DestinationState, 'PENDING'>,
    succeededAt?: Date,
  ): Promise<void> {
    accountId = id(accountId);
    postId = id(postId);
    destinationId = id(destinationId);
    validateOutcome(outcome, succeededAt);
    await this.store.transaction(accountId, async (tx) => {
      if (succeededAt && succeededAt > tx.now())
        throw new Error('Success time is in the future');
      const rows = await tx.records();
      assertAccountIsolation(rows, accountId);
      const record = rows.find((row) => row.postId === postId),
        destination = record?.destinations.find(
          (item) => item.id === destinationId,
        );
      if (!record || !destination)
        throw new Error('Quota reservation not found');
      if (destination.state === outcome) return;
      validateOutcomeTransition(destination.state, outcome);
      destination.state = outcome;
      if (outcome === 'SUCCESS' && record.state !== 'CONSUMED') {
        await this.consumeFirstSuccess(tx, record, postId, succeededAt);
      } else if (
        record.state === 'RESERVED' &&
        record.destinations.every(
          (item) => item.state === 'FAILED' || item.state === 'CANCELLED',
        )
      )
        record.state = 'RELEASED';
      await tx.save(record);
    });
  }
}
