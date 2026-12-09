import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  parseKey,
  validateRedirect,
} from './oauth-crypto.js';

describe('OAuth security primitives', () => {
  const key = Buffer.alloc(32, 17);
  it('authenticates encrypted tokens and binds them to their owner', () => {
    const encrypted = encryptSecret('sensitive-token', key, 'brand/account');
    expect(encrypted).not.toContain('sensitive-token');
    expect(decryptSecret(encrypted, key, 'brand/account')).toBe(
      'sensitive-token',
    );
    expect(() => decryptSecret(encrypted, key, 'another-account')).toThrow();
    expect(() =>
      decryptSecret(`${encrypted}x`, key, 'brand/account'),
    ).toThrow();
  });
  it('accepts only exact allowlisted HTTPS redirects and 32-byte keys', () => {
    expect(
      validateRedirect('https://app.example/callback', [
        'https://app.example/callback',
      ]),
    ).toBe('https://app.example/callback');
    expect(() =>
      validateRedirect('https://app.example/callback?next=https://evil.test', [
        'https://app.example/callback',
      ]),
    ).toThrow();
    expect(() =>
      validateRedirect('https://app.example.evil.test/callback', [
        'https://app.example/callback',
      ]),
    ).toThrow();
    expect(() => parseKey('weak')).toThrow();
    expect(parseKey(key.toString('base64'))).toEqual(key);
  });
});
