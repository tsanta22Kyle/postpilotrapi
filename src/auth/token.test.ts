import { generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { verifyToken } from './token.js';

describe('Supabase token verification', () => {
  it('accepts a signed token with the configured issuer, audience and subject', async () => {
    const keys = await generateKeyPair('ES256');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('https://example.com/auth/v1')
      .setAudience('authenticated')
      .setSubject('d3c46860-d740-48a8-bdaf-738fb712d497')
      .setExpirationTime('5m')
      .sign(keys.privateKey);
    await expect(
      verifyToken(
        token,
        keys.publicKey,
        'https://example.com/auth/v1',
        'authenticated',
      ),
    ).resolves.toBe('d3c46860-d740-48a8-bdaf-738fb712d497');
    await expect(
      verifyToken(
        token,
        keys.publicKey,
        'https://other.example/auth/v1',
        'authenticated',
      ),
    ).rejects.toThrow();
    await expect(
      verifyToken(
        token,
        keys.publicKey,
        'https://example.com/auth/v1',
        'other',
      ),
    ).rejects.toThrow();
  });
  it('rejects expired tokens and tokens without a subject', async () => {
    const keys = await generateKeyPair('ES256');
    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('issuer')
      .setAudience('audience')
      .setSubject('user')
      .setExpirationTime('1s ago')
      .sign(keys.privateKey);
    await expect(
      verifyToken(expired, keys.publicKey, 'issuer', 'audience'),
    ).rejects.toThrow();
    const noSubject = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('issuer')
      .setAudience('audience')
      .setExpirationTime('5m')
      .sign(keys.privateKey);
    await expect(
      verifyToken(noSubject, keys.publicKey, 'issuer', 'audience'),
    ).rejects.toThrow();
  });
  it('rejects malformed tokens and signatures from an untrusted key', async () => {
    const trusted = await generateKeyPair('ES256');
    const attacker = await generateKeyPair('ES256');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('issuer')
      .setAudience('audience')
      .setSubject('user')
      .setExpirationTime('5m')
      .sign(attacker.privateKey);
    await expect(
      verifyToken(token, trusted.publicKey, 'issuer', 'audience'),
    ).rejects.toThrow();
    await expect(
      verifyToken('invalid', trusted.publicKey, 'issuer', 'audience'),
    ).rejects.toThrow();
  });
  it('rejects a signed token whose subject is not a UUID', async () => {
    const keys = await generateKeyPair('ES256');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('issuer')
      .setAudience('audience')
      .setSubject('not-a-uuid')
      .setExpirationTime('5m')
      .sign(keys.privateKey);
    await expect(
      verifyToken(token, keys.publicKey, 'issuer', 'audience'),
    ).rejects.toThrow();
  });
});
