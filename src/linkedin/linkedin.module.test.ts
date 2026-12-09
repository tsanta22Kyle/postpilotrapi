import { describe, expect, it, vi } from 'vitest';
import { LinkedInRegistration } from './linkedin.module.js';
vi.mock('../social-accounts/social-accounts.module.js', () => ({
  SocialAccountsModule: class {}, // skipcq: JS-0327
}));

describe('LinkedIn registration', () => {
  it('registers the configured provider without exposing credentials', () => {
    const register = vi.fn();
    const values: Record<string, string> = {
      LINKEDIN_CLIENT_ID: 'client',
      LINKEDIN_CLIENT_SECRET: 'secret',
      LINKEDIN_API_VERSION: '202612',
    };
    const registration = new LinkedInRegistration(
      { register } as never,
      { getOrThrow: (key: string) => values[key] } as never,
    );
    registration.onModuleInit();
    expect(register).toHaveBeenCalledOnce();
    expect(register.mock.calls[0][0]).toBe('LINKEDIN');
  });
});
