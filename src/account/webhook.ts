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

export function verifyWebhook(
  body: Buffer,
  signature: string,
  secret: string,
): boolean {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export function parseIdentityEvent(body: Buffer): IdentityEvent {
  try {
    const event: unknown = JSON.parse(body.toString('utf8'));
    if (!event || typeof event !== 'object' || Array.isArray(event))
      throw new Error();
    const eventFields = event as Record<string, unknown>;
    if (
      Object.keys(eventFields).some(
        (key) =>
          !['eventId', 'version', 'type', 'subject', 'email'].includes(key),
      ) ||
      typeof eventFields.eventId !== 'string' ||
      !uuid.test(eventFields.eventId) ||
      typeof eventFields.subject !== 'string' ||
      !uuid.test(eventFields.subject) ||
      !Number.isSafeInteger(eventFields.version) ||
      (eventFields.version as number) < 1 ||
      !['identity.upsert', 'identity.delete'].includes(
        eventFields.type as string,
      ) ||
      (eventFields.type === 'identity.upsert' &&
        (typeof eventFields.email !== 'string' ||
          eventFields.email.length > 320 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(eventFields.email))) ||
      (eventFields.email !== undefined && typeof eventFields.email !== 'string')
    )
      throw new Error();
    return eventFields as unknown as IdentityEvent;
  } catch {
    throw new BadRequestException('Invalid identity event');
  }
}
