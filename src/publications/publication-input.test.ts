import { describe, expect, it } from 'vitest';
import {
  validateSchedule,
  validateDestinationPlatforms,
} from './publication-input.js';

const firstAccountId = '123e4567-e89b-42d3-a456-426614174000';
const secondAccountId = '123e4567-e89b-42d3-a456-426614174001';
const base = {
  socialAccountIds: [firstAccountId, secondAccountId],
  scheduledAt: '2030-01-01T00:00:00.000Z',
};
describe('publication input', () => {
  it('accepts explicit valid destination choices', () => {
    expect(
      validateSchedule({
        ...base,
        destinationOptions: [
          {
            socialAccountId: firstAccountId,
            platform: 'PINTEREST',
            boardId: '123',
          },
        ],
      }).destinationOptions,
    ).toHaveLength(1);
  });
  it('rejects repeated accounts and choices for unselected accounts', () => {
    expect(() =>
      validateSchedule({
        ...base,
        socialAccountIds: [firstAccountId, firstAccountId],
      }),
    ).toThrow();
    expect(() =>
      validateSchedule({
        ...base,
        destinationOptions: [
          {
            socialAccountId: '123e4567-e89b-42d3-a456-426614174002',
            platform: 'PINTEREST',
            boardId: '123',
          },
        ],
      }),
    ).toThrow();
  });
  it('rejects missing TikTok consent, contradictory disclosures and unknown fields', () => {
    const choice = {
      socialAccountId: firstAccountId,
      platform: 'TIKTOK',
      confirmedCreatorUsername: 'alice',
      privacyLevel: 'SELF_ONLY',
      allowComments: false,
      autoAddMusic: false,
      commercialContent: false,
      brandContent: false,
      brandOrganic: false,
      isAigc: false,
      consentGiven: true,
      musicUsageConfirmed: true,
      brandedPolicyConfirmed: false,
      coverIndex: 0,
    };
    expect(() =>
      validateSchedule({
        ...base,
        destinationOptions: [{ ...choice, consentGiven: false }],
      }),
    ).toThrow();
    expect(() =>
      validateSchedule({
        ...base,
        destinationOptions: [{ ...choice, commercialContent: true }],
      }),
    ).toThrow();
    expect(() =>
      validateSchedule({
        ...base,
        destinationOptions: [{ ...choice, surprise: true }],
      }),
    ).toThrow();
    expect(
      validateSchedule({ ...base, destinationOptions: [choice] })
        .destinationOptions,
    ).toHaveLength(1);
  });
  it('requires exactly one matching option for each Pinterest or TikTok account', () => {
    const input = validateSchedule({
      ...base,
      destinationOptions: [
        {
          socialAccountId: firstAccountId,
          platform: 'PINTEREST',
          boardId: '123',
        },
      ],
    });
    expect(() =>
      validateDestinationPlatforms(input, [
        { id: firstAccountId, platform: 'PINTEREST' },
        { id: secondAccountId, platform: 'FACEBOOK' },
      ]),
    ).not.toThrow();
    expect(() =>
      validateDestinationPlatforms(input, [
        { id: firstAccountId, platform: 'FACEBOOK' },
        { id: secondAccountId, platform: 'PINTEREST' },
      ]),
    ).toThrow();
    expect(() =>
      validateDestinationPlatforms(input, [
        { id: firstAccountId, platform: 'PINTEREST' },
      ]),
    ).toThrow();
  });
});
