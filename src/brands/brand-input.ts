import { BadRequestException } from '@nestjs/common';

export interface BrandInput {
  name?: string;
  description?: string | null;
  websiteUrl?: string | null;
  industry?: string | null;
  defaultLanguage?: string;
}
export const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function validateBrandKeys(value: Record<string, unknown>): void {
  const keys = Object.keys(value);
  if (
    !keys.length ||
    keys.some(
      (key) =>
        ![
          'name',
          'description',
          'websiteUrl',
          'industry',
          'defaultLanguage',
        ].includes(key),
    )
  )
    throw new BadRequestException('Invalid brand');
}

function validateBrandName(
  value: Record<string, unknown>,
  create: boolean,
): void {
  if (
    (create && value.name === undefined) ||
    (value.name !== undefined &&
      (typeof value.name !== 'string' ||
        value.name.trim().length < 2 ||
        value.name.length > 120))
  )
    throw new BadRequestException('Invalid brand name');
}

function validateBrandDetails(
  value: Record<string, unknown>,
  create: boolean,
): void {
  for (const key of ['description', 'websiteUrl', 'industry']) {
    const field = value[key];
    if (field === undefined) continue;
    if (field === null && !create) continue;
    if (
      typeof field !== 'string' ||
      field.length > (key === 'description' ? 2000 : 2048)
    )
      throw new BadRequestException(`Invalid ${key}`);
    if (key === 'websiteUrl') {
      try {
        if (!['http:', 'https:'].includes(new URL(field).protocol))
          throw new Error();
      } catch {
        throw new BadRequestException('Invalid websiteUrl');
      }
    }
  }
}

function validateBrandLanguage(value: Record<string, unknown>): void {
  if (
    value.defaultLanguage !== undefined &&
    (typeof value.defaultLanguage !== 'string' ||
      !value.defaultLanguage.trim() ||
      value.defaultLanguage.length > 35)
  )
    throw new BadRequestException('Invalid defaultLanguage');
}

export function parseBrandInput(input: unknown, create: boolean): BrandInput {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid brand');
  const value = input as Record<string, unknown>;
  validateBrandKeys(value);
  validateBrandName(value, create);
  validateBrandDetails(value, create);
  validateBrandLanguage(value);
  return {
    ...(value as BrandInput),
    ...(create && value.defaultLanguage === undefined
      ? { defaultLanguage: 'fr' }
      : {}),
  };
}

export function parsePagination(
  cursor: unknown,
  limit: unknown,
): { cursor?: string; limit: number } {
  if (cursor !== undefined && (typeof cursor !== 'string' || !isUuid(cursor)))
    throw new BadRequestException('Invalid cursor');
  if (
    limit !== undefined &&
    (typeof limit !== 'string' || !/^[0-9]+$/.test(limit))
  )
    throw new BadRequestException('Invalid limit');
  const count = limit === undefined ? 20 : Number(limit);
  if (!Number.isSafeInteger(count) || count < 1 || count > 100)
    throw new BadRequestException('Invalid limit');
  return { cursor, limit: count };
}
