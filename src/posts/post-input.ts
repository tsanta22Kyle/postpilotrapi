import { BadRequestException } from '@nestjs/common';
import { isUuid, parsePagination } from '../brands/brand-input.js';

export const postStatuses = [
  'DRAFT',
  'PLANNED',
  'GENERATING',
  'IN_REVIEW',
  'APPROVED',
  'SCHEDULED',
  'PUBLISHED',
  'FAILED',
  'ARCHIVED',
] as const;
const editableStatuses = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'ARCHIVED'];
const platforms = [
  'INSTAGRAM',
  'FACEBOOK',
  'LINKEDIN',
  'TIKTOK',
  'X',
  'PINTEREST',
];
export interface CreatePostInput {
  brandId: string;
  campaignId?: string;
  platforms: string[];
  postType: 'IMAGE' | 'TEXT';
  format: 'SQUARE' | 'PORTRAIT' | 'LANDSCAPE';
  brief: string;
  scheduledAt?: Date;
  referenceAssetIds: string[];
}
export interface UpdatePostInput {
  postType?: 'IMAGE' | 'TEXT';
  format?: 'SQUARE' | 'PORTRAIT' | 'LANDSCAPE';
  title?: string | null;
  caption?: string | null;
  hashtags?: string[];
  callToAction?: string | null;
  scheduledAt?: Date | null;
  status?: string;
}
export interface PostFilters {
  brandId: string;
  campaignId?: string;
  status?: string;
  from?: Date;
  to?: Date;
  cursor?: string;
  limit: number;
}
/** Reject inputs that cannot represent a post object. */
function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid post');
  return input as Record<string, unknown>;
}
/** Require a UUID while preserving the field-specific error. */
function requireUuid(input: unknown, name: string): string {
  if (typeof input !== 'string' || !isUuid(input))
    throw new BadRequestException(`Invalid ${name}`);
  return input;
}
/** Parse a date-time with an explicit offset and a real calendar date. */
function dateTime(value: unknown): Date {
  if (typeof value !== 'string')
    throw new BadRequestException('Invalid date-time');
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(
      value,
    );
  if (!match) throw new BadRequestException('Invalid date-time');
  const [, year, month, day] = match;
  const calendarDate = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (
    !Number.isFinite(calendarDate.getTime()) ||
    calendarDate.toISOString().slice(0, 10) !== `${year}-${month}-${day}`
  )
    throw new BadRequestException('Invalid date-time');
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()))
    throw new BadRequestException('Invalid date-time');
  return result;
}
/** Validate a bounded list of non-empty strings. */
function stringArray(value: unknown, name: string, nonempty = false): string[] {
  if (
    !Array.isArray(value) ||
    (nonempty && !value.length) ||
    value.length > 100 ||
    value.some(
      (item) => typeof item !== 'string' || !item.trim() || item.length > 200,
    )
  )
    throw new BadRequestException(`Invalid ${name}`);
  return value as string[];
}
/** Validate distinct, supported publication platforms. */
function parsePlatforms(value: unknown): string[] {
  const selected = stringArray(value, 'platforms', true);
  if (
    new Set(selected).size !== selected.length ||
    selected.some((platform) => !platforms.includes(platform))
  )
    throw new BadRequestException('Invalid platforms');
  return selected;
}

/** Validate the optional set of reference asset identifiers. */
function parseReferenceAssets(value: unknown): string[] {
  const references =
    value === undefined ? [] : stringArray(value, 'referenceAssetIds');
  if (
    new Set(references).size !== references.length ||
    references.some((referenceId) => !isUuid(referenceId))
  )
    throw new BadRequestException('Invalid referenceAssetIds');
  return references;
}

/** Validate the post type and its visual format. */
function parsePostFormat(
  data: Record<string, unknown>,
): Pick<CreatePostInput, 'postType' | 'format'> {
  if (
    typeof data.postType !== 'string' ||
    !['IMAGE', 'TEXT'].includes(data.postType) ||
    typeof data.format !== 'string' ||
    !['SQUARE', 'PORTRAIT', 'LANDSCAPE'].includes(data.format)
  )
    throw new BadRequestException('Invalid post type or format');
  return {
    postType: data.postType as CreatePostInput['postType'],
    format: data.format as CreatePostInput['format'],
  };
}

/** Require a bounded brief with enough non-whitespace content. */
function parsePostBrief(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.trim().length < 5 ||
    value.length > 5000
  )
    throw new BadRequestException('Invalid brief');
  return value;
}

/** Validate a new post and apply defaults for optional references. */
export function parseCreatePost(input: unknown): CreatePostInput {
  const data = record(input);
  if (
    Object.keys(data).some(
      (key) =>
        ![
          'brandId',
          'campaignId',
          'platforms',
          'postType',
          'format',
          'brief',
          'scheduledAt',
          'referenceAssetIds',
        ].includes(key),
    )
  )
    throw new BadRequestException('Invalid post');
  const brandId = requireUuid(data.brandId, 'brandId');
  const selected = parsePlatforms(data.platforms);
  const postFormat = parsePostFormat(data);
  const brief = parsePostBrief(data.brief);
  const references = parseReferenceAssets(data.referenceAssetIds);
  return {
    brandId,
    ...(data.campaignId === undefined
      ? {}
      : { campaignId: requireUuid(data.campaignId, 'campaignId') }),
    platforms: selected,
    ...postFormat,
    brief,
    ...(data.scheduledAt === undefined
      ? {}
      : { scheduledAt: dateTime(data.scheduledAt) }),
    referenceAssetIds: references,
  };
}
/** Validate optional post type and visual format updates. */
function updatePostTypeAndFormat(
  data: Record<string, unknown>,
  result: UpdatePostInput,
): void {
  if (data.postType !== undefined) {
    if (
      typeof data.postType !== 'string' ||
      !['IMAGE', 'TEXT'].includes(data.postType)
    )
      throw new BadRequestException('Invalid post type');
    result.postType = data.postType as UpdatePostInput['postType'];
  }
  if (data.format !== undefined) {
    if (
      typeof data.format !== 'string' ||
      !['SQUARE', 'PORTRAIT', 'LANDSCAPE'].includes(data.format)
    )
      throw new BadRequestException('Invalid post format');
    result.format = data.format as UpdatePostInput['format'];
  }
}

/** Copy optional text fields, allowing callers to clear them with null. */
function updatePostTextFields(
  data: Record<string, unknown>,
  result: UpdatePostInput,
): void {
  for (const key of ['title', 'caption', 'callToAction'] as const) {
    const value = data[key];
    if (value !== undefined) {
      if (value !== null && (typeof value !== 'string' || value.length > 10000))
        throw new BadRequestException(`Invalid ${key}`);
      result[key] = value as string | null;
    }
  }
}

/** Validate replacement hashtags when provided. */
function updatePostTags(
  data: Record<string, unknown>,
  result: UpdatePostInput,
): void {
  if (data.hashtags !== undefined)
    result.hashtags = stringArray(data.hashtags, 'hashtags');
}

/** Validate editable states and optional schedule changes. */
function updatePostStatusAndSchedule(
  data: Record<string, unknown>,
  result: UpdatePostInput,
): void {
  if (data.status !== undefined) {
    if (
      typeof data.status !== 'string' ||
      !editableStatuses.includes(data.status)
    )
      throw new BadRequestException('Invalid status');
    result.status = data.status;
  }
  if (data.scheduledAt !== undefined)
    result.scheduledAt =
      data.scheduledAt === null ? null : dateTime(data.scheduledAt);
}

/** Validate a partial post update. */
export function parseUpdatePost(input: unknown): UpdatePostInput {
  const data = record(input),
    keys = Object.keys(data);
  if (
    !keys.length ||
    keys.some(
      (key) =>
        ![
          'title',
          'caption',
          'hashtags',
          'callToAction',
          'scheduledAt',
          'status',
          'postType',
          'format',
        ].includes(key),
    )
  )
    throw new BadRequestException('Invalid post update');
  const result: UpdatePostInput = {};
  updatePostTypeAndFormat(data, result);
  updatePostTextFields(data, result);
  updatePostTags(data, result);
  updatePostStatusAndSchedule(data, result);
  return result;
}
/** Parse an optional status without accepting unknown post states. */
function parseFilterStatus(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'string' ||
    !postStatuses.includes(value as (typeof postStatuses)[number])
  )
    throw new BadRequestException('Invalid status');
  return value;
}

/** Parse the optional date range and require its start to precede its end. */
function parseFilterDates(input: Record<string, unknown>): {
  from?: Date;
  to?: Date;
} {
  const from = input.from === undefined ? undefined : dateTime(input.from);
  const to = input.to === undefined ? undefined : dateTime(input.to);
  if (from && to && from >= to)
    throw new BadRequestException('Invalid date range');
  return { from, to };
}

/** Validate listing filters and cursor pagination. */
export function parsePostFilters(input: Record<string, unknown>): PostFilters {
  if (
    Object.keys(input).some(
      (key) =>
        ![
          'brandId',
          'campaignId',
          'status',
          'from',
          'to',
          'cursor',
          'limit',
        ].includes(key),
    )
  )
    throw new BadRequestException('Invalid post filters');
  const brandId = requireUuid(input.brandId, 'brandId');
  const campaignId =
    input.campaignId === undefined
      ? undefined
      : requireUuid(input.campaignId, 'campaignId');
  const status = parseFilterStatus(input.status);
  const { from, to } = parseFilterDates(input);
  return {
    brandId,
    campaignId,
    status,
    from,
    to,
    ...parsePagination(input.cursor, input.limit),
  };
}
