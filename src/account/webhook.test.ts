import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhook, parseIdentityEvent } from './webhook.js';

describe('identity webhook', () => {
  const secret = 'a-long-test-secret-for-hmac';
  const body = Buffer.from(
    JSON.stringify({
      eventId: 'd3c46860-d740-48a8-bdaf-738fb712d496',
      version: 1,
      type: 'identity.upsert',
      subject: 'd3c46860-d740-48a8-bdaf-738fb712d497',
      email: 'user@example.com',
    }),
  );
  it('accepts only a valid signature of the exact raw body', () => {
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    expect(verifyWebhook(body, signature, secret)).toBe(true);
    expect(
      verifyWebhook(Buffer.concat([body, Buffer.from(' ')]), signature, secret),
    ).toBe(false);
    expect(verifyWebhook(body, 'bad', secret)).toBe(false);
  });
  it('validates event type, version, identity and upsert email', () => {
    expect(parseIdentityEvent(body)).toMatchObject({
      type: 'identity.upsert',
      version: 1,
    });
    expect(() => parseIdentityEvent(Buffer.from('{"version":1}'))).toThrow();
    expect(() =>
      parseIdentityEvent(
        Buffer.from(body.toString().replace('user@example.com', 'invalid')),
      ),
    ).toThrow();
  });
});
