import { BadRequestException } from '@nestjs/common';
import type { ProfileUpdate } from './account.repository.js';

/** Validate the fields a user may change on their own profile. */
export function parseProfileUpdate(input: unknown): ProfileUpdate {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid profile');
  const profile = input as Record<string, unknown>;
  const keys = Object.keys(profile);
  if (
    !keys.length ||
    keys.some(
      (key) =>
        !['displayName', 'avatarUrl', 'locale', 'timezone'].includes(key),
    )
  )
    throw new BadRequestException('Invalid profile');
  validateDisplayName(profile.displayName);
  validateAvatarUrl(profile.avatarUrl);
  validateLocaleAndTimezone(profile);
  return profile as ProfileUpdate;
}

/** Reject empty or excessively long display names. */
function validateDisplayName(value: unknown): void {
  if (
    value !== undefined &&
    (typeof value !== 'string' || !value.trim() || value.length > 100)
  )
    throw new BadRequestException('Invalid displayName');
}

/** Accept a missing, cleared, or HTTP(S) avatar URL. */
function validateAvatarUrl(value: unknown): void {
  if (value === undefined || value === null) return;
  try {
    if (
      typeof value !== 'string' ||
      !['http:', 'https:'].includes(new URL(value).protocol)
    )
      throw new Error();
  } catch {
    throw new BadRequestException('Invalid avatarUrl');
  }
}

/** Validate profile settings before checking that the timezone exists. */
function validateLocaleAndTimezone(profile: Record<string, unknown>): void {
  for (const key of ['locale', 'timezone']) {
    const value = profile[key];
    if (
      value !== undefined &&
      (typeof value !== 'string' || !value.trim() || value.length > 100)
    )
      throw new BadRequestException('Invalid profile');
  }
  if (typeof profile.timezone !== 'string') return;
  try {
    new Intl.DateTimeFormat('en', {
      timeZone: profile.timezone,
    }).resolvedOptions();
  } catch {
    throw new BadRequestException('Invalid timezone');
  }
}
