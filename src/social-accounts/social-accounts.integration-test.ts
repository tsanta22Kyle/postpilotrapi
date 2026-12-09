import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { DatabaseService } from '../core/database.service.js';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { BrandsRepository } from '../brands/brands.repository.js';
import { SocialAccountsService } from './social-accounts.service.js';
import { SocialAccountsRepository } from './social-accounts.repository.js';
import { SocialProviderRegistry } from './social-provider.js';
import { digestState } from './oauth-crypto.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('social OAuth persistence on PostgreSQL', () => {
  it('binds one-use state to a brand, encrypts tokens, isolates accounts and disconnects', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const brands = new BrandsService(new BrandsRepository(db));
    const identities = new AccountService(new AccountRepository(db));
    const registry = new SocialProviderRegistry();
    let exchanges = 0;
    registry.register('PINTEREST', {
      // Match the asynchronous dependency contract. skipcq: JS-0116
      authorizationUrl: async ({ state }) =>
        `https://provider.example/auth?state=${state}`,
      // Match the asynchronous dependency contract. skipcq: JS-0116
      exchange: async () => {
        exchanges++;
        return {
          providerAccountId: 'external',
          displayName: 'Example',
          accessToken: 'access-secret',
          refreshToken: 'refresh-secret',
          permissions: ['pins:write'],
        };
      },
    });
    const settings: Record<string, string> = {
      SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
      SOCIAL_OAUTH_CALLBACK_URL: 'https://api.example/social-accounts/callback',
      SOCIAL_OAUTH_REDIRECT_URLS: 'https://app.example/settings',
    };
    const service = new SocialAccountsService(
      new SocialAccountsRepository(db),
      brands,
      { getOrThrow: (key: string) => settings[key] } as never,
      registry,
    );
    const owner = randomUUID(),
      outsider = randomUUID();
    try {
      for (const subject of [owner, outsider])
        await identities.receive({
          eventId: randomUUID(),
          version: 1,
          type: 'identity.upsert',
          subject,
          email: `${subject}@example.com`,
        });
      const brand = await brands.create(owner, { name: 'Social test' });
      await expect(
        service.start(outsider, {
          brandId: brand.id,
          platform: 'PINTEREST',
          redirectUri: 'https://app.example/settings',
        }),
      ).rejects.toThrow();
      await expect(
        service.start(owner, {
          brandId: brand.id,
          platform: 'PINTEREST',
          redirectUri: 'https://evil.example',
        }),
      ).rejects.toThrow();
      const started = await service.start(owner, {
        brandId: brand.id,
        platform: 'PINTEREST',
        redirectUri: 'https://app.example/settings',
      });
      const state = new URL(started.authorizationUrl).searchParams.get('state');
      assert.ok(state);
      const responses = await Promise.allSettled([
        service.callback({ state, code: 'code' }),
        service.callback({ state, code: 'code' }),
      ]);
      expect(
        responses.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const success = responses.find((result) => result.status === 'fulfilled');
      expect(success?.status === 'fulfilled' ? success.value : '').toBe(
        'https://app.example/settings?oauth=success',
      );
      expect(exchanges).toBe(1);
      const consumed = await db.db.orm.public.SocialOAuthState.where({
        stateHash: digestState(state),
      }).first();
      expect(consumed).toMatchObject({ verifierEncrypted: '' });
      const accounts = await service.list(owner, brand.id);
      expect(accounts).toHaveLength(1);
      expect(JSON.stringify(accounts)).not.toContain('secret');
      await expect(service.list(outsider, brand.id)).rejects.toThrow();
      const stored = await db.db.orm.public.SocialAccount.where({
        id: accounts[0].id,
      }).first();
      assert.ok(stored);
      expect(stored.tokenEncrypted).not.toContain('access-secret');
      const internal = await service.withConnectedAccount(
        owner,
        accounts[0].id,
        'PINTEREST',
        // Match the asynchronous dependency contract. skipcq: JS-0116
        async (account) => {
          expect(account.accessToken).toBe('access-secret');
          return { authorized: true };
        },
      );
      expect(internal).toEqual({ authorized: true });
      await expect(
        service.withConnectedAccount(
          outsider,
          accounts[0].id,
          'PINTEREST',
          // Match the asynchronous dependency contract. skipcq: JS-0116
          async () => null,
        ),
      ).rejects.toThrow();
      await expect(
        service.withConnectedAccount(
          owner,
          accounts[0].id,
          'TIKTOK',
          // Match the asynchronous dependency contract. skipcq: JS-0116
          async () => null,
        ),
      ).rejects.toThrow();
      await expect(
        service.disconnect(outsider, accounts[0].id),
      ).rejects.toThrow();
      await service.disconnect(owner, accounts[0].id);
      const disconnected = await db.db.orm.public.SocialAccount.where({
        id: accounts[0].id,
      }).first();
      expect(disconnected).toMatchObject({
        status: 'DISCONNECTED',
        tokenEncrypted: null,
        refreshEncrypted: null,
      });
      await expect(
        service.withConnectedAccount(
          owner,
          accounts[0].id,
          'PINTEREST',
          // Match the asynchronous dependency contract. skipcq: JS-0116
          async () => null,
        ),
      ).rejects.toThrow();
      const failed = await service.start(owner, {
        brandId: brand.id,
        platform: 'PINTEREST',
      });
      const failedState = new URL(failed.authorizationUrl).searchParams.get(
        'state',
      );
      assert.ok(failedState);
      expect(
        await service.callback({ state: failedState, error: 'access_denied' }),
      ).toBe('https://app.example/settings?oauth=error');
      await expect(
        service.callback({ state: failedState, code: 'code' }),
      ).rejects.toThrow();
      const expired = await service.start(owner, {
        brandId: brand.id,
        platform: 'PINTEREST',
        redirectUri: 'https://app.example/settings',
      });
      const expiredState = new URL(expired.authorizationUrl).searchParams.get(
        'state',
      );
      assert.ok(expiredState);
      await db.db.orm.public.SocialOAuthState.where({
        stateHash: digestState(expiredState),
      }).update({ expiresAt: new Date(0) });
      await expect(
        service.callback({ state: expiredState, code: 'code' }),
      ).rejects.toThrow();
      expect(exchanges).toBe(1);
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
