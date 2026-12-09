import { BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface IdentityEvent {
  eventId: string;
  version: number;
  type: 'identity.upsert' | 'identity.delete';
  subject: string;
  email?: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Authenticate the exact raw webhook body using a constant-time comparison. */
export function verifyWebhook(
  body: Buffer,
  signature: string,
  secret: string,
): boolean {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

/** Parse a signed webhook body after signature verification. */
export function parseIdentityEvent(body: Buffer): IdentityEvent {
  try {
    const event: unknown = JSON.parse(body.toString('utf8'));
    if (!event || typeof event !== 'object' || Array.isArray(event))
      throw new Error();
    const eventFields = event as Record<string, unknown>;
    if (!hasValidIdentityFields(eventFields) || !hasValidEmail(eventFields))
      throw new Error();
    return eventFields as unknown as IdentityEvent;
  } catch {
    throw new BadRequestException('Invalid identity event');
  }
}

/** Check the event envelope and the identities it references. */
function hasValidIdentityFields(fields: Record<string, unknown>): boolean {
  return (
    !Object.keys(fields).some(
      (key) =>
        !['eventId', 'version', 'type', 'subject', 'email'].includes(key),
    ) &&
    typeof fields.eventId === 'string' &&
    uuid.test(fields.eventId) &&
    typeof fields.subject === 'string' &&
    uuid.test(fields.subject) &&
    Number.isSafeInteger(fields.version) &&
    (fields.version as number) >= 1 &&
    ['identity.upsert', 'identity.delete'].includes(fields.type as string)
  );
}

/** Require a valid email for upserts and permit an omitted email for deletes. */
function hasValidEmail(fields: Record<string, unknown>): boolean {
  if (fields.email !== undefined && typeof fields.email !== 'string')
    return false;
  if (fields.type !== 'identity.upsert') return true;
  return (
    typeof fields.email === 'string' &&
    fields.email.length <= 320 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)
  );
}
