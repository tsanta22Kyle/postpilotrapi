import { BadRequestException } from '@nestjs/common';

const arrayFields = [
  'products',
  'services',
  'audience',
  'toneOfVoice',
  'keyMessages',
  'avoidedTopics',
  'competitors',
  'objectives',
] as const;
export type ContextInput = Record<(typeof arrayFields)[number], string[]> & {
  businessSummary: string | null;
  sourceNotes: string | null;
};
/** Validate lists and apply defaults for optional context fields. */
function parseContextLists(value: Record<string, unknown>): ContextInput {
  const result = {} as ContextInput;
  for (const key of arrayFields) {
    const field = value[key];
    if (
      field === undefined &&
      !['audience', 'toneOfVoice', 'objectives'].includes(key)
    ) {
      result[key] = [];
      continue;
    }
    if (
      !Array.isArray(field) ||
      field.length > 100 ||
      field.some((item) => typeof item !== 'string' || item.length > 2000)
    )
      throw new BadRequestException(`Invalid ${key}`);
    result[key] = field as string[];
  }
  return result;
}

/** Validate optional free-text context fields. */
function addContextNotes(
  value: Record<string, unknown>,
  result: ContextInput,
): void {
  for (const key of ['businessSummary', 'sourceNotes'] as const) {
    const field = value[key];
    if (
      field !== undefined &&
      field !== null &&
      (typeof field !== 'string' || field.length > 10000)
    )
      throw new BadRequestException(`Invalid ${key}`);
    result[key] = (field as string | null | undefined) ?? null;
  }
}

/** Validate a brand context and fill in optional defaults. */
export function parseContext(input: unknown): ContextInput {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid brand context');
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).some(
      (key) =>
        ![...arrayFields, 'businessSummary', 'sourceNotes'].includes(key),
    )
  )
    throw new BadRequestException('Invalid brand context');
  const result = parseContextLists(value);
  addContextNotes(value, result);
  return result;
}
