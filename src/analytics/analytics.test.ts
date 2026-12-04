import { describe, expect, it } from 'vitest';
import { aggregateSnapshots } from './analytics.js';
const base = {
  brandId: 'brand-a',
  platform: 'FACEBOOK',
  publicationId: 'p1',
  date: '2026-12-01',
  timezone: 'UTC',
  impressions: 10,
  engagements: 2,
  reach: 8,
};
const query = {
  brandId: 'brand-a',
  from: '2026-12-01',
  to: '2026-12-02',
  timezone: 'UTC',
  coverageComplete: true,
};
describe('analytics snapshots', () => {
  it('deduplicates repeated snapshots and includes both date bounds', () => {
    const result = aggregateSnapshots(query, [
      base,
      base,
      { ...base, publicationId: 'p2', date: '2026-12-02', impressions: 5 },
    ]);
    expect(result.totals.impressions).toEqual({ value: 15, complete: true });
    expect(result.totals.engagements).toEqual({ value: 4, complete: true });
    expect(result.totals.reach).toBeUndefined();
  });
  it('rejects conflicting duplicates and does not include another brand or date', () => {
    expect(() =>
      aggregateSnapshots(query, [base, { ...base, impressions: 11 }]),
    ).toThrow();
    const result = aggregateSnapshots(query, [
      base,
      { ...base, brandId: 'foreign', impressions: 99 },
      { ...base, publicationId: 'p3', date: '2026-12-03', impressions: 99 },
    ]);
    expect(result.totals.impressions?.value).toBe(10);
  });
  it('marks missing metrics partial rather than treating them as zero', () => {
    const result = aggregateSnapshots(query, [
      base,
      {
        ...base,
        publicationId: 'p2',
        date: '2026-12-02',
        impressions: undefined,
        engagements: undefined,
      },
    ]);
    expect(result.totals.impressions).toEqual({ value: 10, complete: false });
    expect(result.totals.engagements).toEqual({ value: 2, complete: false });
    expect(result.totals.publishedPosts).toBeUndefined();
  });
  it('does not invent metrics from absent data', () => {
    expect(
      aggregateSnapshots({ ...query, coverageComplete: false }, []).totals,
    ).toEqual({});
  });
  it('rejects invalid calendars, timezone mismatches and unsafe counts', () => {
    expect(() =>
      aggregateSnapshots({ ...query, from: '2026-02-30' }, []),
    ).toThrow();
    expect(() =>
      aggregateSnapshots({ ...query, timezone: 'Not/AZone' }, []),
    ).toThrow();
    expect(() =>
      aggregateSnapshots(query, [{ ...base, timezone: 'Europe/Paris' }]),
    ).toThrow();
    expect(() =>
      aggregateSnapshots(query, [{ ...base, impressions: -1 }]),
    ).toThrow();
  });
  it('keeps platform observations separate and does not mark incomplete coverage complete', () => {
    const result = aggregateSnapshots({ ...query, coverageComplete: false }, [
      base,
      {
        ...base,
        platform: 'X',
        publicationId: 'p2',
        impressions: 4,
        engagements: undefined,
      },
    ]);
    expect(result.totals.impressions).toEqual({ value: 14, complete: false });
    expect(result.byPlatform.map((row) => row.platform)).toEqual([
      'FACEBOOK',
      'X',
    ]);
    expect(result.byPlatform[1].engagements).toBeUndefined();
  });
  it('rejects overflow and accepts calendar days around daylight saving changes without guessing instants', () => {
    expect(() =>
      aggregateSnapshots(query, [
        { ...base, impressions: Number.MAX_SAFE_INTEGER },
        { ...base, publicationId: 'p2', impressions: 1 },
      ]),
    ).toThrow();
    const result = aggregateSnapshots(
      {
        ...query,
        from: '2026-03-28',
        to: '2026-03-30',
        timezone: 'Europe/Paris',
      },
      [{ ...base, date: '2026-03-29', timezone: 'Europe/Paris' }],
    );
    expect(result.totals.impressions?.value).toBe(10);
  });
});
