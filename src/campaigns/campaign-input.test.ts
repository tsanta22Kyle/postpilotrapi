import { describe, expect, it } from 'vitest';
import { parseCampaignInput, validateDateRange } from './campaign-input.js';

describe('campaign input', () => {
  const valid = {
    brandId: 'd3c46860-d740-48a8-bdaf-738fb712d497',
    name: 'Launch',
    objective: 'Reach',
    platforms: ['INSTAGRAM'],
  };
  it('requires an authorized brand identifier and validates unique supported platforms', () => {
    expect(parseCampaignInput(valid, true)).toMatchObject({
      ...valid,
      targetAudience: [],
    });
    expect(() =>
      parseCampaignInput({ ...valid, platforms: ['X', 'X'] }, true),
    ).toThrow();
    expect(() =>
      parseCampaignInput({ ...valid, platforms: ['OTHER'] }, true),
    ).toThrow();
    expect(() =>
      parseCampaignInput({ ...valid, status: 'APPROVED' }, true),
    ).toThrow();
  });
  it('validates real calendar dates, order, and target', () => {
    expect(() =>
      parseCampaignInput({ ...valid, startDate: '2026-02-30' }, true),
    ).toThrow();
    expect(() =>
      parseCampaignInput({ ...valid, postsTarget: 0 }, true),
    ).toThrow();
    expect(() => validateDateRange('2026-12-02', '2026-12-01')).toThrow();
  });
  it('requires creation fields but allows clearing dates on updates', () => {
    expect(() =>
      parseCampaignInput({ ...valid, objective: undefined }, true),
    ).toThrow('Invalid objective');
    expect(() => parseCampaignInput({ brandId: valid.brandId }, false)).toThrow(
      'Invalid campaign',
    );
    expect(
      parseCampaignInput({ startDate: null, endDate: null }, false),
    ).toEqual({ startDate: null, endDate: null });
  });
});
