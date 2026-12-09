import { describe, expect, it } from 'vitest';
import {
  canCreateCampaign,
  canUsePlatforms,
  canUsePosts,
  parseBillingConfig,
  freezeFirstSuccess,
  postsConsumedInPeriod,
} from './billing-policy.js';

const production = {
  NODE_ENV: 'production',
  BILLING_PLAN_1_PRICE: '10.50',
  BILLING_PLAN_1_PLATFORM_LIMIT: '3',
  BILLING_PLAN_1_POST_LIMIT: '20',
  BILLING_PLAN_2_PRICE: '20',
  BILLING_PLAN_2_PLATFORM_LIMIT: '6',
  BILLING_PLAN_2_POST_LIMIT: '100',
  BILLING_PLAN_3_PRICE: '100',
  BILLING_PLAN_3_PLATFORM_LIMIT: 'unlimited',
  BILLING_PLAN_3_POST_LIMIT: 'unlimited',
};
const postA = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const postB = 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
const postC = 'cccccccc-cccc-4ccc-accc-cccccccccccc';
const postD = 'dddddddd-dddd-4ddd-addd-dddddddddddd';

describe('billing policy', () => {
  it('validates all paid offers without inventing prices or currency', () => {
    const config = parseBillingConfig(production);
    expect(config).toMatchObject({
      enabled: true,
      plans: {
        FREE: { platformLimit: 2, monthlyPostLimit: 3, campaigns: false },
        PAID_1: { price: '10.50', platformLimit: 3, monthlyPostLimit: 20 },
        PAID_3: { platformLimit: null, monthlyPostLimit: null },
      },
    });
    expect(() => parseBillingConfig({ NODE_ENV: 'production' })).toThrow();
    expect(() => parseBillingConfig({})).toThrow('NODE_ENV');
    expect(() => parseBillingConfig({ NODE_ENV: 'production ' })).toThrow(
      'NODE_ENV',
    );
    expect(() =>
      parseBillingConfig({ ...production, BILLING_PLAN_1_PRICE: '-10' }),
    ).toThrow();
    expect(() =>
      parseBillingConfig({ ...production, BILLING_PLAN_2_POST_LIMIT: '0' }),
    ).toThrow();
  });
  it('counts distinct social platforms rather than accounts', () => {
    const config = parseBillingConfig(production);
    expect(
      canUsePlatforms(config, 'FREE', ['INSTAGRAM', 'INSTAGRAM'], ['FACEBOOK'])
        .allowed,
    ).toBe(true);
    expect(
      canUsePlatforms(config, 'FREE', ['INSTAGRAM', 'FACEBOOK'], ['LINKEDIN']),
    ).toMatchObject({ allowed: false, reason: 'PLATFORM_LIMIT' });
  });
  it('counts each distinct post once even when used for several destinations', () => {
    const config = parseBillingConfig(production);
    expect(
      canUsePosts(
        config,
        'FREE',
        [postA, postB, postB.toUpperCase()],
        [postB, postC],
      ).allowed,
    ).toBe(true);
    expect(
      canUsePosts(config, 'FREE', [postA, postB, postC], [postD]),
    ).toMatchObject({ allowed: false, reason: 'MONTHLY_POST_LIMIT' });
  });
  it('freezes the user timezone and calendar month of the first successful publication', () => {
    const februaryPost = freezeFirstSuccess(
      postA,
      new Date('2026-01-31T22:00:00Z'),
      'Indian/Antananarivo',
    );
    const januaryPost = freezeFirstSuccess(
      postB,
      new Date('2026-01-31T20:00:00Z'),
      'Indian/Antananarivo',
    );
    const utcPost = freezeFirstSuccess(
      postC,
      new Date('2026-02-02T10:00:00Z'),
      'UTC',
    );
    expect(februaryPost).toMatchObject({
      period: '2026-02',
      timeZone: 'Indian/Antananarivo',
    });
    expect(januaryPost.period).toBe('2026-01');
    expect(
      postsConsumedInPeriod(
        [
          februaryPost,
          { ...februaryPost, postId: postA.toUpperCase() },
          januaryPost,
          utcPost,
        ],
        '2026-02',
      ),
    ).toEqual([postA, postC]);
    expect(() =>
      postsConsumedInPeriod(
        [februaryPost, { ...februaryPost, period: '2026-01' }],
        '2026-02',
      ),
    ).toThrow();
    expect(() => freezeFirstSuccess(postA, new Date(), 'Not/A_Zone')).toThrow();
  });
  it('disables all restrictions outside production and blocks FREE campaigns in production', () => {
    const dev = parseBillingConfig({ NODE_ENV: 'development' });
    expect(canCreateCampaign(dev, 'FREE').allowed).toBe(true);
    expect(
      canUsePosts(dev, 'FREE', [postA, postB, postC], [postD]).allowed,
    ).toBe(true);
    expect(
      canCreateCampaign(parseBillingConfig(production), 'FREE'),
    ).toMatchObject({ allowed: false, reason: 'CAMPAIGNS_NOT_INCLUDED' });
    expect(
      canCreateCampaign(parseBillingConfig(production), 'PAID_1').allowed,
    ).toBe(true);
  });
});
it('fails closed for an ambiguous production environment name', () => {
  expect(() => parseBillingConfig({ NODE_ENV: 'prod' })).toThrow();
});
