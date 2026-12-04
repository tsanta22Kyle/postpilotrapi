import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { SocialProviderRegistry } from '../src/social-accounts/social-provider.js';

describe('opt-in social provider wiring', () => {
  let app: INestApplication;
  beforeAll(async () => {
    for (const [key, value] of Object.entries({
      SOCIAL_ACCOUNTS_ENABLED: 'true',
      SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
      SOCIAL_OAUTH_CALLBACK_URL: 'https://api.example/social-accounts/callback',
      SOCIAL_OAUTH_REDIRECT_URLS: 'https://app.example/settings',
      LINKEDIN_ENABLED: 'true',
      LINKEDIN_CLIENT_ID: 'client',
      LINKEDIN_CLIENT_SECRET: 'secret',
      LINKEDIN_API_VERSION: '202612',
      X_ENABLED: 'true',
      X_CLIENT_ID: 'xclient',
      X_CLIENT_SECRET: 'xsecret',
      PINTEREST_ENABLED: 'true',
      PINTEREST_CLIENT_ID: 'client',
      PINTEREST_CLIENT_SECRET: 'secret',
      TIKTOK_ENABLED: 'true',
      TIKTOK_CLIENT_KEY: 'key',
      TIKTOK_CLIENT_SECRET: 'secret',
      TIKTOK_VERIFIED_MEDIA_PREFIX: 'https://media.example/assets/',
    }))
      vi.stubEnv(key, value);
    const { AppModule } = await import('../src/app.module.js');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  }, 30000);
  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });
  it('registers the configured social providers in the shared registry', () => {
    const registry = app.get(SocialProviderRegistry);
    expect(registry.get('LINKEDIN')).toBeDefined();
    expect(registry.get('X')).toBeDefined();
    expect(registry.get('PINTEREST')).toBeDefined();
    expect(registry.get('TIKTOK')).toBeDefined();
  });
});
