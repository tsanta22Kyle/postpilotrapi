import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { SocialAccountsController } from './social-accounts.controller.js';
import { SocialAccountsService } from './social-accounts.service.js';

describe('OAuth callback HTTP', () => {
  it('redirects to the service-approved URL without reflecting provider data', async () => {
    const callback = vi
      .fn()
      .mockResolvedValue('https://app.example/settings?oauth=success');
    const fixture = await Test.createTestingModule({
      controllers: [SocialAccountsController],
      providers: [{ provide: SocialAccountsService, useValue: { callback } }],
    }).compile();
    const app = fixture.createNestApplication();
    await app.init();
    const response = await request(app.getHttpServer())
      .get('/social-accounts/callback')
      .query({ state: 'state-value', code: 'provider-secret' })
      .expect(302);
    expect(response.headers.location).toBe(
      'https://app.example/settings?oauth=success',
    );
    expect(response.headers.location).not.toContain('provider-secret');
    await app.close();
  });
  it('passes the authenticated subject and accepts only a Page ID', async () => {
    const listFacebookPages = vi.fn().mockResolvedValue({
      brandId: 'brand',
      pages: [{ id: '123', name: 'Page' }],
      expiresAt: new Date(),
    });
    const selectFacebookPage = vi.fn().mockResolvedValue({
      id: 'account',
      brandId: 'brand',
      displayName: 'Page',
    });
    const fixture = await Test.createTestingModule({
      controllers: [SocialAccountsController],
      providers: [
        {
          provide: SocialAccountsService,
          useValue: { listFacebookPages, selectFacebookPage },
        },
      ],
    }).compile();
    const app = fixture.createNestApplication();
    app.use(
      (
        req: { auth?: { subject: string } },
        _res: unknown,
        next: () => void,
      ) => {
        req.auth = { subject: 'owner' };
        next();
      },
    );
    await app.init();
    const base = '/social-accounts/facebook/page-selections/opaque';
    await request(app.getHttpServer()).get(base).expect(200);
    expect(listFacebookPages).toHaveBeenCalledWith('owner', 'opaque');
    await request(app.getHttpServer())
      .post(base)
      .send({ pageId: '123', token: 'bad' })
      .expect(400);
    await request(app.getHttpServer())
      .post(base)
      .send({ pageId: '123' })
      .expect(200);
    expect(selectFacebookPage).toHaveBeenCalledWith('owner', 'opaque', '123');
    await app.close();
  });
});
