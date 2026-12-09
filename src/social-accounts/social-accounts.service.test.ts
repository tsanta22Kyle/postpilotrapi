import { describe, expect, it, vi } from 'vitest';
import { SocialAccountsService } from './social-accounts.service.js';

describe('social OAuth cleanup', () => {
  it('asks the repository to remove expired records', async () => {
    const purgeExpired = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const settings: Record<string, string> = {
      SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
      SOCIAL_OAUTH_CALLBACK_URL: 'https://api.example/callback',
      SOCIAL_OAUTH_REDIRECT_URLS: 'https://app.example/settings',
    };
    const service = new SocialAccountsService(
      { purgeExpired } as never,
      {} as never,
      { getOrThrow: (key: string) => settings[key] } as never,
      {} as never,
    );
    await expect(service.purgeExpired()).resolves.toBeUndefined();
    expect(purgeExpired).toHaveBeenCalledWith(expect.any(Date));
  });
});
