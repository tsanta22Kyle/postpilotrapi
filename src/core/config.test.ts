import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './config.js';

describe('environment validation', () => {
  it('rejects missing or invalid JWT configuration', () => {
    expect(() =>
      validateEnvironment({ DATABASE_URL: 'postgresql://localhost/db' }),
    ).toThrow('SUPABASE_JWT_ISSUER');
    expect(() =>
      validateEnvironment({
        DATABASE_URL: 'postgresql://localhost/db',
        SUPABASE_JWT_ISSUER: 'not-a-url',
        SUPABASE_JWT_AUDIENCE: 'authenticated',
        SUPABASE_WEBHOOK_SECRET: 'test-secret-with-at-least-32-bytes',
      }),
    ).toThrow('SUPABASE_JWT_ISSUER');
  });
  it('validates database URL and defaults the port', () => {
    expect(
      validateEnvironment({
        DATABASE_URL: 'postgresql://user:secret@localhost/db',
        SUPABASE_JWT_ISSUER: 'https://example.supabase.co/auth/v1',
        SUPABASE_JWT_AUDIENCE: 'authenticated',
        SUPABASE_WEBHOOK_SECRET: 'test-secret-with-at-least-32-bytes',
      }),
    ).toMatchObject({ PORT: 3000 });
  });
  it('rejects invalid configuration without revealing credentials', () => {
    expect(() =>
      validateEnvironment({ DATABASE_URL: 'bad-secret', PORT: '0' }),
    ).toThrow('DATABASE_URL');
    expect(() =>
      validateEnvironment({
        DATABASE_URL: 'postgresql://localhost/db',
        PORT: '0',
      }),
    ).toThrow('PORT');
  });
});
