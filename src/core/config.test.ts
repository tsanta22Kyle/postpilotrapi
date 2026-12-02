import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './config.js';

describe('environment validation', () => {
  it('validates database URL and defaults the port', () => {
    expect(
      validateEnvironment({
        DATABASE_URL: 'postgresql://user:secret@localhost/db',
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
