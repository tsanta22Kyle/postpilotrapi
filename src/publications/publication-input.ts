import { BadRequestException } from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';

export type PinterestOptions = {
  socialAccountId: string;
  platform: 'PINTEREST';
  boardId: string;
};
export type TikTokOptions = {
  socialAccountId: string;
  platform: 'TIKTOK';
  confirmedCreatorUsername: string;
  privacyLevel: string;
  allowComments: boolean;
  autoAddMusic: boolean;
  commercialContent: boolean;
  brandContent: boolean;
  brandOrganic: boolean;
  isAigc: boolean;
  consentGiven: true;
  musicUsageConfirmed: true;
  brandedPolicyConfirmed: boolean;
  coverIndex: number;
};
export type DestinationOptions = PinterestOptions | TikTokOptions;
export type ScheduleInput = {
  socialAccountIds: string[];
  scheduledAt: Date;
  captionOverride?: string;
  destinationOptions: DestinationOptions[];
};
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const allowed = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).every((key) => keys.includes(key));
const nonempty = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 256;
const tiktokKeys = [
  'socialAccountId',
  'platform',
  'confirmedCreatorUsername',
  'privacyLevel',
  'allowComments',
  'autoAddMusic',
  'commercialContent',
  'brandContent',
  'brandOrganic',
  'isAigc',
  'consentGiven',
  'musicUsageConfirmed',
  'brandedPolicyConfirmed',
  'coverIndex',
];
const tiktokBools = [
  'allowComments',
  'autoAddMusic',
  'commercialContent',
  'brandContent',
  'brandOrganic',
  'isAigc',
  'brandedPolicyConfirmed',
];
const fail = (): never => {
  throw new BadRequestException('Invalid publication request');
};

/** Enforce TikTok disclosure and commercial content restrictions. */
function validateTikTokDisclosure(option: Record<string, unknown>): void {
  if (option.commercialContent !== (option.brandContent || option.brandOrganic))
    fail();
  if (!option.commercialContent) return;
  if (!option.brandedPolicyConfirmed || option.privacyLevel === 'SELF_ONLY')
    fail();
}

/** Validate required creator choices and consent for TikTok. */
function validateTikTokOption(option: Record<string, unknown>): void {
  validateTikTokConsentAndCover(option);
  validateTikTokDisclosure(option);
}

/** Require consent and a non-negative cover index before publication. */
function validateTikTokConsentAndCover(option: Record<string, unknown>): void {
  if (
    !allowed(option, tiktokKeys) ||
    !nonempty(option.confirmedCreatorUsername) ||
    !nonempty(option.privacyLevel) ||
    tiktokBools.some((key) => typeof option[key] !== 'boolean')
  )
    fail();
  if (
    option.consentGiven !== true ||
    option.musicUsageConfirmed !== true ||
    !Number.isSafeInteger(option.coverIndex) ||
    (option.coverIndex as number) < 0
  )
    fail();
}

/** Check that an option belongs to one selected account and is not repeated. */
function assertSelectedDestination(
  option: unknown,
  ids: string[],
  seen: Set<string>,
): asserts option is Record<string, unknown> & { socialAccountId: string } {
  if (
    !object(option) ||
    typeof option.socialAccountId !== 'string' ||
    !ids.includes(option.socialAccountId) ||
    seen.has(option.socialAccountId)
  )
    throw new BadRequestException('Invalid publication request');
}

/** Validate the board identifier expected by Pinterest. */
function validatePinterestOption(option: Record<string, unknown>): void {
  if (
    !allowed(option, ['socialAccountId', 'platform', 'boardId']) ||
    !nonempty(option.boardId)
  )
    fail();
}

/** Check that each destination choice refers to one selected account. */
function validateDestinationOption(
  option: unknown,
  ids: string[],
  seen: Set<string>,
): void {
  assertSelectedDestination(option, ids, seen);
  seen.add(option.socialAccountId);
  if (option.platform === 'PINTEREST') {
    validatePinterestOption(option);
    return;
  }
  if (option.platform !== 'TIKTOK') fail();
  validateTikTokOption(option);
}

/** Validate a non-empty set of distinct social account identifiers. */
function parseDestinationIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 100 ||
    value.some((id) => typeof id !== 'string' || !isUuid(id)) ||
    new Set(value).size !== value.length
  )
    return fail();
  return value;
}

/** Parse the scheduled instant and validate an optional caption override. */
function parseScheduledAt(input: Record<string, unknown>): Date {
  if (
    typeof input.scheduledAt !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(
      input.scheduledAt,
    )
  )
    return fail();
  const scheduledAt = new Date(input.scheduledAt);
  if (
    !Number.isFinite(scheduledAt.getTime()) ||
    (input.captionOverride !== undefined &&
      (typeof input.captionOverride !== 'string' ||
        input.captionOverride.length > 63206))
  )
    return fail();
  return scheduledAt;
}

/** Validate the schedule and destination choices supplied by the caller. */
export function validateSchedule(input: unknown): ScheduleInput {
  if (
    !object(input) ||
    !allowed(input, [
      'socialAccountIds',
      'scheduledAt',
      'captionOverride',
      'destinationOptions',
    ])
  )
    return fail();
  const ids = parseDestinationIds(input.socialAccountIds);
  const scheduledAt = parseScheduledAt(input);
  const options = input.destinationOptions ?? [];
  if (!Array.isArray(options) || options.length > ids.length) return fail();
  const seen = new Set<string>();
  for (const option of options) validateDestinationOption(option, ids, seen);
  return {
    socialAccountIds: ids,
    scheduledAt,
    captionOverride: input.captionOverride as string | undefined,
    destinationOptions: options as DestinationOptions[],
  };
}
/** Verify that the loaded accounts match the caller's requested destinations. */
function validateLoadedAccounts(
  input: ScheduleInput,
  accounts: Array<{ id: string; platform: string }>,
): void {
  if (
    accounts.length !== input.socialAccountIds.length ||
    new Set(accounts.map((account) => account.id)).size !== accounts.length ||
    accounts.some((account) => !input.socialAccountIds.includes(account.id))
  )
    throw new BadRequestException('Invalid publication destinations');
}

/** Ensure that each platform receives exactly the options it supports. */
function validateAccountOptions(
  accounts: Array<{ id: string; platform: string }>,
  options: Map<string, DestinationOptions>,
): void {
  for (const account of accounts) {
    const option = options.get(account.id);
    if (account.platform === 'PINTEREST' || account.platform === 'TIKTOK') {
      if (!option || option.platform !== account.platform)
        throw new BadRequestException(
          'Missing publication destination choices',
        );
    } else if (option)
      throw new BadRequestException(
        'Unexpected publication destination choices',
      );
  }
}

/** Enforce option cardinality and platform matching after loading authoritative accounts. */
export function validateDestinationPlatforms(
  input: ScheduleInput,
  accounts: Array<{ id: string; platform: string }>,
): void {
  validateLoadedAccounts(input, accounts);
  const options = new Map(
    input.destinationOptions.map((entry) => [entry.socialAccountId, entry]),
  );
  validateAccountOptions(accounts, options);
}
