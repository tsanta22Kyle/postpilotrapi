import { describe, expect, it, vi } from 'vitest';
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
describe.skipIf(!url)('Facebook Page selection on PostgreSQL', () => {
  it('keeps the pending credential encrypted and binds a single-use selection to its owner and brand', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const brands = new BrandsService(new BrandsRepository(db));
    const identities = new AccountService(new AccountRepository(db));
    const registry = new SocialProviderRegistry();
    const selectPage = vi.fn().mockResolvedValue({
      providerAccountId: '456',
      displayName: 'Second',
      accessToken: 'page-secret',
      permissions: ['pages_manage_posts'],
    });
    registry.register('FACEBOOK', {
      // Match the asynchronous dependency contract. skipcq: JS-0116
      authorizationUrl: async ({ state }) =>
        `https://provider.example/auth?state=${state}`,
      // Match the asynchronous dependency contract. skipcq: JS-0116
      exchange: async () => {
        throw new Error('No implicit selection');
      },
      // Match the asynchronous dependency contract. skipcq: JS-0116
      beginPageSelection: async () => ({
        pendingToken: 'user-secret',
        permissions: ['pages_manage_posts'],
      }),
      // Match the asynchronous dependency contract. skipcq: JS-0116
      listPages: async () => [
        { id: '123', name: 'First' },
        { id: '456', name: 'Second' },
      ],
      selectPage,
    } as never);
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
      const brand = await brands.create(owner, { name: 'Page selection' });
      const start = await service.start(owner, {
        brandId: brand.id,
        platform: 'FACEBOOK',
      });
      const state = new URL(start.authorizationUrl).searchParams.get('state');
      assert.ok(state);
      const redirected = await service.callback({ state, code: 'code' });
      const redirect = new URL(redirected);
      expect(redirect.searchParams.get('oauth')).toBe('select_page');
      expect(redirected).not.toContain('user-secret');
      const selectionId = redirect.searchParams.get('selectionId');
      assert.ok(selectionId);
      const stored = await db.db.orm.public.SocialPageSelection.where({
        selectionHash: digestState(selectionId),
      }).first();
      assert.ok(stored);
      expect(stored.tokenEncrypted).not.toContain('user-secret');
      await expect(
        service.listFacebookPages(outsider, selectionId),
      ).rejects.toThrow();
      const options = await service.listFacebookPages(owner, selectionId);
      expect(options).toMatchObject({
        brandId: brand.id,
        pages: [
          { id: '123', name: 'First' },
          { id: '456', name: 'Second' },
        ],
      });
      expect(JSON.stringify(options)).not.toContain('secret');
      await expect(
        service.selectFacebookPage(outsider, selectionId, '456'),
      ).rejects.toThrow();
      const attempts = await Promise.allSettled([
        service.selectFacebookPage(owner, selectionId, '456'),
        service.selectFacebookPage(owner, selectionId, '456'),
      ]);
      expect(
        attempts.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(selectPage).toHaveBeenCalledOnce();
      const selected = attempts.find((result) => result.status === 'fulfilled');
      expect(
        selected?.status === 'fulfilled' ? selected.value : null,
      ).toMatchObject({
        brandId: brand.id,
        platform: 'FACEBOOK',
        displayName: 'Second',
      });
      expect(JSON.stringify(selected)).not.toContain('secret');
      const consumed = await db.db.orm.public.SocialPageSelection.where({
        selectionHash: digestState(selectionId),
      }).first();
      expect(consumed).toMatchObject({ tokenEncrypted: '' });
      await expect(
        service.listFacebookPages(owner, selectionId),
      ).rejects.toThrow();
      const startAgain = await service.start(owner, {
        brandId: brand.id,
        platform: 'FACEBOOK',
      });
      const stateAgain = new URL(startAgain.authorizationUrl).searchParams.get(
        'state',
      );
      assert.ok(stateAgain);
      const selectionAgain = new URL(
        await service.callback({ state: stateAgain, code: 'code' }),
      ).searchParams.get('selectionId');
      assert.ok(selectionAgain);
      await db.db.orm.public.SocialPageSelection.where({
        selectionHash: digestState(selectionAgain),
      }).update({ expiresAt: new Date(0) });
      await expect(
        service.listFacebookPages(owner, selectionAgain),
      ).rejects.toThrow();
      await expect(
        service.selectFacebookPage(owner, selectionAgain, '456'),
      ).rejects.toThrow();
      expect(selectPage).toHaveBeenCalledOnce();
      await service.purgeExpired();
      expect(
        await db.db.orm.public.SocialPageSelection.where({
          selectionHash: digestState(selectionAgain),
        }).first(),
      ).toBeNull();
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
