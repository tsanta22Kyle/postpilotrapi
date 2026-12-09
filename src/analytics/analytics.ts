export type AnalyticsSnapshot = {
  brandId: string;
  platform: string;
  publicationId: string;
  /** The provider's local reporting day in the specified timezone. */
  date: string;
  timezone: string;
  /** Counts are non-overlapping daily increments, never lifetime totals. */
  impressions?: number;
  engagements?: number;
  /** Unique reach is not additive across days or publications. */
  reach?: number;
};
export type AnalyticsQuery = {
  brandId: string;
  from: string;
  to: string;
  timezone: string;
  coverageComplete: boolean;
};
type Metric = { value: number; complete: boolean };
type Metrics = {
  impressions?: Metric;
  engagements?: Metric;
  reach?: Metric;
  publishedPosts?: Metric;
};
const platforms = new Set([
  'FACEBOOK',
  'INSTAGRAM',
  'LINKEDIN',
  'TIKTOK',
  'X',
  'PINTEREST',
]);
/** Check a real calendar date in ISO format. */
function isValidDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
/** Check a named timezone accepted by the JavaScript runtime. */
function isValidTimezone(value: string): boolean {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 100 ||
    /^[+-]/.test(value)
  )
    return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions();
    return true;
  } catch {
    return false;
  }
}
/** Aggregate additive counts while tracking whether coverage is complete. */
function metrics(
  rows: AnalyticsSnapshot[],
  coverageComplete: boolean,
): Metrics {
  const result: Metrics = {};
  for (const key of ['impressions', 'engagements'] as const) {
    const values = rows.flatMap((row) => {
      const value = row[key];
      return value === undefined ? [] : [value];
    });
    if (!values.length) continue;
    const value = values.reduce((sum, current) => sum + current, 0);
    if (!Number.isSafeInteger(value))
      throw new Error('Analytics count exceeds safe integer');
    result[key] = {
      value,
      complete: coverageComplete && values.length === rows.length,
    };
  }
  if (rows.length === 1 && rows[0].reach !== undefined)
    result.reach = { value: rows[0].reach, complete: coverageComplete };
  return result;
}
/** Check the requested date range without converting local days to UTC. */
function isValidDateRange(from: string, to: string): boolean {
  return isValidDate(from) && isValidDate(to) && from <= to;
}

/** Reject invalid aggregation inputs before inspecting snapshots. */
function assertValidQuery(
  query: AnalyticsQuery,
  snapshots: readonly AnalyticsSnapshot[],
): void {
  if (
    !query ||
    typeof query.brandId !== 'string' ||
    !query.brandId ||
    !isValidDateRange(query.from, query.to) ||
    !isValidTimezone(query.timezone) ||
    typeof query.coverageComplete !== 'boolean' ||
    !Array.isArray(snapshots)
  )
    throw new Error('Invalid analytics query');
}
/** Ensure each snapshot uses the requested timezone and a supported platform. */
function assertValidSnapshot(
  row: AnalyticsSnapshot,
  query: AnalyticsQuery,
): void {
  if (
    !isValidDate(row.date) ||
    !isValidTimezone(row.timezone) ||
    row.timezone !== query.timezone ||
    typeof row.publicationId !== 'string' ||
    !row.publicationId ||
    !platforms.has(row.platform)
  )
    throw new Error('Invalid analytics snapshot');
}
/** Require non-negative integer provider counts. */
function assertValidCounts(row: AnalyticsSnapshot): void {
  for (const value of [row.impressions, row.engagements, row.reach])
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0))
      throw new Error('Invalid analytics count');
}
/** Reject duplicate snapshots that disagree about their counts. */
function assertNoConflict(
  previous: AnalyticsSnapshot | undefined,
  row: AnalyticsSnapshot,
): void {
  if (
    previous &&
    (previous.impressions !== row.impressions ||
      previous.engagements !== row.engagements ||
      previous.reach !== row.reach)
  )
    throw new Error('Conflicting analytics snapshot');
}
/** Pure aggregation; callers authorize the brand and establish coverage before calling. */
export function aggregateSnapshots(
  query: AnalyticsQuery,
  snapshots: readonly AnalyticsSnapshot[],
) {
  assertValidQuery(query, snapshots);
  const unique = new Map<string, AnalyticsSnapshot>();
  for (const row of snapshots) {
    if (!row || row.brandId !== query.brandId) continue;
    assertValidSnapshot(row, query);
    if (row.date < query.from || row.date > query.to) continue;
    assertValidCounts(row);
    const key = JSON.stringify([row.platform, row.publicationId, row.date]);
    assertNoConflict(unique.get(key), row);
    unique.set(key, row);
  }
  const rows = [...unique.values()];
  const groups = new Map<string, AnalyticsSnapshot[]>();
  for (const row of rows) {
    const group = groups.get(row.platform) ?? [];
    group.push(row);
    groups.set(row.platform, group);
  }
  return {
    period: { from: query.from, to: query.to, timezone: query.timezone },
    totals: metrics(rows, query.coverageComplete),
    byPlatform: [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([platform, group]) => ({
        platform,
        ...metrics(group, query.coverageComplete),
      })),
  };
}
