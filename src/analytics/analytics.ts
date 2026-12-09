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
function date(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
function timezone(value: string): boolean {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 100 ||
    /^[+-]/.test(value)
  )
    return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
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
/** Pure aggregation; callers authorize the brand and establish coverage before calling. */
export function aggregateSnapshots(
  query: AnalyticsQuery,
  snapshots: readonly AnalyticsSnapshot[],
) {
  if (
    !query ||
    typeof query.brandId !== 'string' ||
    !query.brandId ||
    !date(query.from) ||
    !date(query.to) ||
    query.from > query.to ||
    !timezone(query.timezone) ||
    typeof query.coverageComplete !== 'boolean' ||
    !Array.isArray(snapshots)
  )
    throw new Error('Invalid analytics query');
  const unique = new Map<string, AnalyticsSnapshot>();
  for (const row of snapshots) {
    if (!row || row.brandId !== query.brandId) continue;
    if (
      !date(row.date) ||
      !timezone(row.timezone) ||
      row.timezone !== query.timezone ||
      typeof row.publicationId !== 'string' ||
      !row.publicationId ||
      !platforms.has(row.platform)
    )
      throw new Error('Invalid analytics snapshot');
    if (row.date < query.from || row.date > query.to) continue;
    for (const value of [row.impressions, row.engagements, row.reach])
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 0))
        throw new Error('Invalid analytics count');
    const key = JSON.stringify([row.platform, row.publicationId, row.date]);
    const previous = unique.get(key);
    if (
      previous &&
      (previous.impressions !== row.impressions ||
        previous.engagements !== row.engagements ||
        previous.reach !== row.reach)
    )
      throw new Error('Conflicting analytics snapshot');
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
