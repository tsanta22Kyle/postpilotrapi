export const BILLING_PLAN_CODES = [
  'FREE',
  'PAID_1',
  'PAID_2',
  'PAID_3',
] as const;
export type BillingPlanCode = (typeof BILLING_PLAN_CODES)[number];
export type BillingPlan = {
  price: string | null;
  platformLimit: number | null;
  monthlyPostLimit: number | null;
  campaigns: boolean;
};
export type BillingConfig =
  | { enabled: false }
  | { enabled: true; plans: Record<BillingPlanCode, BillingPlan> };
export type BillingDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        'PLATFORM_LIMIT' | 'MONTHLY_POST_LIMIT' | 'CAMPAIGNS_NOT_INCLUDED';
      limit?: number;
      projected?: number;
    };

const supportedPlatforms = new Set([
  'INSTAGRAM',
  'FACEBOOK',
  'LINKEDIN',
  'TIKTOK',
  'X',
  'PINTEREST',
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parse a positive configured quota or the unlimited sentinel. */
function quota(value: unknown, key: string): number | null {
  if (value === 'unlimited') return null;
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value))
    throw new Error(`${key} must be a positive integer or unlimited`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed))
    throw new Error(`${key} must be a positive integer or unlimited`);
  return parsed;
}
/** Validate a positive decimal price without rounding it. */
function price(value: unknown, key: string): string {
  if (
    typeof value !== 'string' ||
    value.length > 30 ||
    !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value) ||
    !/[1-9]/.test(value)
  )
    throw new Error(`${key} must be a positive decimal amount`);
  return value;
}
/** Amounts are decimal strings; currency, period and payment semantics are intentionally unspecified. */
export function parseBillingConfig(
  env: Record<string, unknown>,
): BillingConfig {
  if (
    typeof env.NODE_ENV !== 'string' ||
    !['production', 'development', 'test', 'staging', 'preview'].includes(
      env.NODE_ENV,
    )
  )
    throw new Error(
      'NODE_ENV must explicitly identify the runtime environment',
    );
  if (env.NODE_ENV !== 'production') return { enabled: false };
  const paid = (n: 1 | 2 | 3): BillingPlan => {
    const prefix = `BILLING_PLAN_${n}`;
    return {
      price: price(env[`${prefix}_PRICE`], `${prefix}_PRICE`),
      platformLimit: quota(
        env[`${prefix}_PLATFORM_LIMIT`],
        `${prefix}_PLATFORM_LIMIT`,
      ),
      monthlyPostLimit: quota(
        env[`${prefix}_POST_LIMIT`],
        `${prefix}_POST_LIMIT`,
      ),
      campaigns: true,
    };
  };
  return {
    enabled: true,
    plans: {
      FREE: {
        price: null,
        platformLimit: 2,
        monthlyPostLimit: 3,
        campaigns: false,
      },
      PAID_1: paid(1),
      PAID_2: paid(2),
      PAID_3: paid(3),
    },
  };
}
/** Reject plan codes that are not configured by the application. */
function assertPlan(plan: BillingPlanCode): void {
  if (!BILLING_PLAN_CODES.includes(plan))
    throw new Error('Invalid billing plan');
}

/** Inputs must cover the entire user's account, not just one brand or social account. */
export function canUsePlatforms(
  config: BillingConfig,
  plan: BillingPlanCode,
  current: readonly string[],
  requested: readonly string[],
): BillingDecision {
  assertPlan(plan);
  const all = [...current, ...requested];
  if (all.some((platform) => !supportedPlatforms.has(platform)))
    throw new Error('Invalid social platform');
  if (!config.enabled) return { allowed: true };
  const count = new Set(all).size,
    limit = config.plans[plan].platformLimit;
  return limit !== null && count > limit
    ? { allowed: false, reason: 'PLATFORM_LIMIT', limit, projected: count }
    : { allowed: true };
}

/** The caller supplies confirmed first-success consumption records for the account and prospective IDs; this does not reserve or debit quota. */
export function canUsePosts(
  config: BillingConfig,
  plan: BillingPlanCode,
  current: readonly string[],
  requested: readonly string[],
): BillingDecision {
  assertPlan(plan);
  const all = [...current, ...requested];
  if (all.some((id) => typeof id !== 'string' || !UUID.test(id)))
    throw new Error('Invalid post ID');
  if (!config.enabled) return { allowed: true };
  const count = new Set(all.map((id) => id.toLowerCase())).size,
    limit = config.plans[plan].monthlyPostLimit;
  return limit !== null && count > limit
    ? { allowed: false, reason: 'MONTHLY_POST_LIMIT', limit, projected: count }
    : { allowed: true };
}
/** Determine whether the selected plan permits campaign creation. */
export function canCreateCampaign(
  config: BillingConfig,
  plan: BillingPlanCode,
): BillingDecision {
  assertPlan(plan);
  return !config.enabled || config.plans[plan].campaigns
    ? { allowed: true }
    : { allowed: false, reason: 'CAMPAIGNS_NOT_INCLUDED' };
}

export interface FrozenPostConsumption {
  postId: string;
  period: string;
  timeZone: string;
}
const PERIOD = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

/** Reject malformed first-success records before counting them toward quota. */
function validateConsumptionRecord(row: FrozenPostConsumption): void {
  if (
    !row ||
    typeof row.postId !== 'string' ||
    !UUID.test(row.postId) ||
    typeof row.period !== 'string' ||
    !PERIOD.test(row.period) ||
    typeof row.timeZone !== 'string' ||
    !row.timeZone.trim()
  )
    throw new Error('Invalid consumption record');
}

/** A post cannot have two different frozen billing periods or timezones. */
function validateConsistentConsumption(
  previous: FrozenPostConsumption | undefined,
  current: FrozenPostConsumption,
): void {
  if (
    previous &&
    (previous.period !== current.period ||
      previous.timeZone !== current.timeZone)
  )
    throw new Error('Conflicting consumption records');
}

/** Compute the calendar month in the user timezone at first success. */
function successPeriod(succeededAt: Date, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  });
  const parts = formatter.formatToParts(succeededAt);
  const year = parts
    .find((part) => part.type === 'year')
    ?.value?.padStart(4, '0');
  const month = parts.find((part) => part.type === 'month')?.value;
  const period = `${year}-${month}`;
  if (!PERIOD.test(period)) throw new Error();
  return period;
}

/** Called for the first successful delivery only; the caller must persist the result immutably and atomically once per post. */
export function freezeFirstSuccess(
  postId: string,
  succeededAt: Date,
  timeZone: string,
): FrozenPostConsumption {
  if (typeof postId !== 'string' || !UUID.test(postId))
    throw new Error('Invalid post ID');
  if (!(succeededAt instanceof Date) || !Number.isFinite(succeededAt.getTime()))
    throw new Error('Invalid success timestamp');
  if (typeof timeZone !== 'string' || !timeZone || timeZone !== timeZone.trim())
    throw new Error('Invalid user time zone');
  try {
    const period = successPeriod(succeededAt, timeZone);
    return { postId: postId.toLowerCase(), period, timeZone };
  } catch {
    throw new Error('Invalid user time zone or timestamp');
  }
}

/** Counts immutable first-success rows across all brands belonging to one account; never recomputes historical periods from a changed timezone. */
export function postsConsumedInPeriod(
  rows: readonly FrozenPostConsumption[],
  period: string,
): string[] {
  if (typeof period !== 'string' || !PERIOD.test(period))
    throw new Error('Invalid billing period');
  const seen = new Map<string, FrozenPostConsumption>();
  for (const row of rows) {
    validateConsumptionRecord(row);
    const id = row.postId.toLowerCase();
    validateConsistentConsumption(seen.get(id), row);
    seen.set(id, row);
  }
  return [...seen.entries()]
    .filter(([, row]) => row.period === period)
    .map(([id]) => id)
    .sort();
}
