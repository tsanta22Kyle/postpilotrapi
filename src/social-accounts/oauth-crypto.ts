import { BadRequestException } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

/** Decode the canonical base64 key used to encrypt social account tokens. */
export function parseKey(value: string): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value))
    throw new Error(
      'SOCIAL_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
    );
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value)
    throw new Error(
      'SOCIAL_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
    );
  return key;
}
/** Encrypt a token and bind it to its account-specific associated data. */
export function encryptSecret(value: string, key: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('hex')}.${cipher.getAuthTag().toString('hex')}.${body.toString('hex')}`;
}
/** Validate the serialized token envelope before decoding cryptographic fields. */
function parseEncryptedToken(value: string): {
  iv: string;
  tag: string;
  body: string;
} {
  const fields = value.split('.');
  if (
    fields.length !== 4 ||
    fields[0] !== 'v1' ||
    !/^[0-9a-f]{24}$/.test(fields[1]) ||
    !/^[0-9a-f]{32}$/.test(fields[2]) ||
    !/^(?:[0-9a-f]{2})*$/.test(fields[3])
  )
    throw new Error('Invalid encrypted token');
  return {
    iv: fields[1],
    tag: fields[2],
    body: fields[3],
  };
}

/** Authenticate and decrypt a versioned token with the same associated data. */
export function decryptSecret(value: string, key: Buffer, aad: string): string {
  const { iv, tag, body } = parseEncryptedToken(value);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(body, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}
/** Allow only exact, credential-free HTTPS redirect URIs from the allowlist. */
export function validateRedirect(value: string, allowed: string[]): string {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      !allowed.includes(value)
    )
      throw new Error();
    return value;
  } catch {
    throw new BadRequestException('Invalid redirect URI');
  }
}
/** Store a digest of OAuth state instead of the original secret. */
export function digestState(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
/** Generate a fresh OAuth state value. */
export function newState(): string {
  return randomBytes(32).toString('base64url');
}
/** Generate a fresh PKCE verifier. */
export function newVerifier(): string {
  return randomBytes(32).toString('base64url');
}
/** Derive the SHA-256 PKCE challenge sent to the provider. */
export function challenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}
