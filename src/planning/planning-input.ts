import { BadRequestException } from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';

export interface PlannedItemInput {
  id?: string;
  topic: string;
  angle?: string;
  objective: string;
  contentType?: string;
  platform: string;
  scheduledAt: string;
  notes?: string;
}
export interface PlanningInput {
  items: PlannedItemInput[];
}
const platforms = [
  'INSTAGRAM',
  'FACEBOOK',
  'LINKEDIN',
  'TIKTOK',
  'X',
  'PINTEREST',
];
const contentTypes = [
  'EDUCATIONAL',
  'PROMOTIONAL',
  'ENTERTAINMENT',
  'COMMUNITY',
  'TESTIMONIAL',
  'ANNOUNCEMENT',
];
/** Require an object before reading planning fields. */
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid planning input');
  return input as Record<string, unknown>;
}
/** Convert a valid offset date-time to UTC without accepting invalid calendar dates. */
function timestamp(value: unknown): string {
  if (typeof value !== 'string')
    throw new BadRequestException('Invalid scheduledAt');
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(
      value,
    );
  if (!match) throw new BadRequestException('Invalid scheduledAt');
  const [, year, month, day] = match;
  const calendar = new Date(`${year}-${month}-${day}T00:00:00Z`);
  const instant = new Date(value);
  if (
    !Number.isFinite(calendar.getTime()) ||
    calendar.toISOString().slice(0, 10) !== `${year}-${month}-${day}` ||
    !Number.isFinite(instant.getTime())
  )
    throw new BadRequestException('Invalid scheduledAt');
  return instant.toISOString();
}
/** Validate required and optional planning text fields. */
function validatePlanningText(value: Record<string, unknown>): void {
  for (const key of ['topic', 'objective'] as const)
    if (
      typeof value[key] !== 'string' ||
      !(value[key] as string).trim() ||
      (value[key] as string).length > 2000
    )
      throw new BadRequestException(`Invalid ${key}`);
  for (const key of ['angle', 'notes'] as const)
    if (
      value[key] !== undefined &&
      (typeof value[key] !== 'string' || (value[key] as string).length > 5000)
    )
      throw new BadRequestException(`Invalid ${key}`);
}

/** Reject invalid or duplicate item identifiers and record valid identifiers. */
function validatePlanningId(value: unknown, ids: Set<string>): void {
  if (
    value !== undefined &&
    (typeof value !== 'string' || !isUuid(value) || ids.has(value))
  )
    throw new BadRequestException('Invalid planning item ID');
  if (typeof value === 'string') ids.add(value);
}

/** Validate platform, optional content type and identifier uniqueness. */
function validatePlanningDestination(
  value: Record<string, unknown>,
  ids: Set<string>,
): asserts value is Record<string, unknown> & { platform: string } {
  if (typeof value.platform !== 'string' || !platforms.includes(value.platform))
    throw new BadRequestException('Invalid platform');
  if (
    value.contentType !== undefined &&
    (typeof value.contentType !== 'string' ||
      !contentTypes.includes(value.contentType))
  )
    throw new BadRequestException('Invalid content type');
  validatePlanningId(value.id, ids);
}

/** Validate a planning item and reject duplicate identifiers. */
function parsePlanningItem(raw: unknown, ids: Set<string>): PlannedItemInput {
  const value = object(raw);
  if (
    Object.keys(value).some(
      (key) =>
        ![
          'id',
          'topic',
          'angle',
          'objective',
          'contentType',
          'platform',
          'scheduledAt',
          'notes',
        ].includes(key),
    )
  )
    throw new BadRequestException('Invalid planning item');
  validatePlanningText(value);
  validatePlanningDestination(value, ids);
  return {
    ...(value.id === undefined ? {} : { id: value.id as string }),
    topic: value.topic as string,
    ...(value.angle === undefined ? {} : { angle: value.angle as string }),
    objective: value.objective as string,
    ...(value.contentType === undefined
      ? {}
      : { contentType: value.contentType as string }),
    platform: value.platform,
    scheduledAt: timestamp(value.scheduledAt),
    ...(value.notes === undefined ? {} : { notes: value.notes as string }),
  };
}

/** Validate a planning document and its items. */
export function parsePlanningInput(input: unknown): PlanningInput {
  const data = object(input);
  if (
    Object.keys(data).some((key) => key !== 'items') ||
    !Array.isArray(data.items) ||
    data.items.length > 100
  )
    throw new BadRequestException('Invalid planning input');
  const ids = new Set<string>();
  const items = data.items.map((raw) => parsePlanningItem(raw, ids));
  return { items };
}
