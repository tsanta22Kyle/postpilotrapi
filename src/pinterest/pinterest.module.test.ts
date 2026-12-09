import { describe, expect, it, vi } from 'vitest';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import { PinterestRegistration } from './pinterest.module.js';
vi.mock('../social-accounts/social-accounts.module.js', () => ({
  SocialAccountsModule: class {}, // skipcq: JS-0327
}));

describe('Pinterest provider registration', () => {
  it('registers the provider once with platform-owned credentials', () => {
    const registry = new SocialProviderRegistry();
    const config = {
      getOrThrow: (key: string) =>
        key === 'PINTEREST_CLIENT_ID' ? '12345' : 'server-secret',
    };
    const registration = new PinterestRegistration(registry, config as never);
    registration.onModuleInit();
    expect(registry.get('PINTEREST')).toBeDefined();
    expect(() => registration.onModuleInit()).toThrow('already registered');
  });
});
