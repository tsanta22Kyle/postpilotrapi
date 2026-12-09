import { BadRequestException } from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';

export const statuses = [
  'DRAFT',
  'PLANNING',
  'PLANNING_READY',
  'APPROVED',
  'IN_PROGRESS',
  'COMPLETED',
  'ARCHIVED',
] as const;
const platforms = [
  'INSTAGRAM',
  'FACEBOOK',
  'LINKEDIN',
  'TIKTOK',
  'X',
  'PINTEREST',
];
export interface CampaignInput {
  brandId?: string;
  name?: string;
  objective?: string;
  brief?: string;
  targetAudience?: string[];
  platforms?: string[];
  startDate?: string | null;
  endDate?: string | null;
  postsTarget?: number | null;
}

/** Reject a campaign whose end precedes its start. */
export function validateDateRange(
  start?: string | null,
  end?: string | null,
): void {
  if (start && end && start > end)
    throw new BadRequestException(
      'Campaign startDate must not be after endDate',
    );
}

/** Restrict fields and require a valid brand when creating a campaign. */
function validateCampaignKeys(
  value: Record<string, unknown>,
  create: boolean,
): void {
  const allowed = [
    'name',
    'objective',
    'brief',
    'targetAudience',
    'platforms',
    'startDate',
    'endDate',
    'postsTarget',
    ...(create ? ['brandId'] : []),
  ];
  if (
    !Object.keys(value).length ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw new BadRequestException('Invalid campaign');
  if (create && (typeof value.brandId !== 'string' || !isUuid(value.brandId)))
    throw new BadRequestException('Invalid brandId');
}

/** Validate one campaign text field, accounting for create and update rules. */
function validateCampaignTextField(
  key: 'name' | 'objective' | 'brief',
  field: unknown,
  create: boolean,
): void {
  if (field === undefined && (!create || key === 'brief')) return;
  if (typeof field !== 'string')
    throw new BadRequestException(`Invalid ${key}`);
  if (field.length > (key === 'name' ? 160 : 10000))
    throw new BadRequestException(`Invalid ${key}`);
  if (key === 'name' && field.trim().length < 2)
    throw new BadRequestException(`Invalid ${key}`);
  if (key === 'objective' && !field.trim())
    throw new BadRequestException(`Invalid ${key}`);
}

/** Check the campaign name, objective and optional brief in API order. */
function validateCampaignText(
  value: Record<string, unknown>,
  create: boolean,
): void {
  for (const key of ['name', 'objective', 'brief'] as const)
    validateCampaignTextField(key, value[key], create);
}

/** Check that platforms are supported, non-empty and unique. */
function hasValidPlatforms(platformList: string[]): boolean {
  return (
    platformList.length > 0 &&
    new Set(platformList).size === platformList.length &&
    platformList.every((platform) => platforms.includes(platform))
  );
}

/** Limit campaign lists to bounded strings before applying field-specific rules. */
function isBoundedStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every((item) => typeof item === 'string' && item.length <= 2000)
  );
}

/** Validate the lists of target audiences and social platforms. */
function validateCampaignLists(
  value: Record<string, unknown>,
  create: boolean,
): void {
  for (const key of ['platforms', 'targetAudience'] as const) {
    const field = value[key];
    if (field === undefined && (!create || key === 'targetAudience')) continue;
    if (
      !isBoundedStringList(field) ||
      (key === 'platforms' && !hasValidPlatforms(field))
    )
      throw new BadRequestException(`Invalid ${key}`);
  }
}

/** Reject invalid calendar dates such as February 30. */
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value
  );
}

/** Check calendar dates and allow clearing dates on update. */
function validateCampaignDates(
  value: Record<string, unknown>,
  create: boolean,
): void {
  for (const key of ['startDate', 'endDate'] as const) {
    const field = value[key];
    if (field === undefined || (field === null && !create)) continue;
    if (!isCalendarDate(field)) throw new BadRequestException(`Invalid ${key}`);
  }
}

/** Check the optional target number of posts. */
function validatePostsTarget(
  value: Record<string, unknown>,
  create: boolean,
): void {
  if (
    value.postsTarget !== undefined &&
    !(value.postsTarget === null && !create) &&
    (!Number.isInteger(value.postsTarget) ||
      (value.postsTarget as number) < 1 ||
      (value.postsTarget as number) > 100)
  )
    throw new BadRequestException('Invalid postsTarget');
}

/** Validate campaign fields and apply creation defaults. */
export function parseCampaignInput(
  body: unknown,
  create: boolean,
): CampaignInput {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Invalid campaign');
  const value = body as Record<string, unknown>;
  validateCampaignKeys(value, create);
  validateCampaignText(value, create);
  validateCampaignLists(value, create);
  validateCampaignDates(value, create);
  validatePostsTarget(value, create);
  validateDateRange(
    value.startDate as string | null | undefined,
    value.endDate as string | null | undefined,
  );
  return {
    ...(value as CampaignInput),
    ...(create && value.targetAudience === undefined
      ? { targetAudience: [] }
      : {}),
  };
}
