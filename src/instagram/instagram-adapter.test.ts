import { describe, expect, it, vi } from 'vitest';
import { InstagramAdapter, InstagramFailure } from './instagram-adapter.js';

const config = {
  appId: '123',
  appSecret: 'secret',
  apiVersion: 'v27.0',
  imageHosts: ['cdn.example.com'],
};
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('InstagramAdapter', () => {
  it('requests explicit account selection and does not expose credentials', async () => {
    const adapter = new InstagramAdapter(config);
    const url = new URL(
      await adapter.authorizationUrl({
        state: 'state',
        codeChallenge: 'challenge',
        callbackUrl: 'https://app.example/cb',
      }),
    );
    expect(url.searchParams.get('scope')).toContain(
      'instagram_content_publish',
    );
    await expect(adapter.exchange()).rejects.toMatchObject({
      code: 'ACCOUNT_SELECTION_REQUIRED',
    });
  });
  it('creates an image container from an approved storage host', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ id: '42' }));
    const adapter = new InstagramAdapter(config, fetcher);
    await expect(
      adapter.createContainer({
        accountId: '123',
        accessToken: 'secret',
        imageUrl: 'https://cdn.example.com/image.jpg',
        caption: 'hello',
      }),
    ).resolves.toBe('42');
    expect(fetcher).toHaveBeenCalledOnce();
    await expect(
      adapter.createContainer({
        accountId: '123',
        accessToken: 'secret',
        imageUrl: 'https://evil.example/image.jpg',
        caption: '',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('does not publish before ready or publish an already published container', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(response({ status_code: 'IN_PROGRESS' }));
    const adapter = new InstagramAdapter(config, fetcher);
    await expect(
      adapter.publishContainer({
        accountId: '123',
        accessToken: 'secret',
        containerId: '42',
      }),
    ).rejects.toMatchObject({ code: 'NOT_READY' });
    fetcher.mockResolvedValue(response({ status_code: 'PUBLISHED' }));
    await expect(
      adapter.publishContainer({
        accountId: '123',
        accessToken: 'secret',
        containerId: '42',
      }),
    ).rejects.toMatchObject({ code: 'ALREADY_PUBLISHED' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('marks ambiguous publication failures as non-retryable', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ status_code: 'FINISHED' }))
      .mockRejectedValueOnce(new Error('secret'));
    const adapter = new InstagramAdapter(config, fetcher);
    const result = await adapter
      .publishContainer({
        accountId: '123',
        accessToken: 'secret',
        containerId: '42',
      })
      .catch((e: unknown) => e);
    expect(result).toBeInstanceOf(InstagramFailure);
    expect(result).toMatchObject({ code: 'UNKNOWN_OUTCOME', retryable: false });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('blocks OAuth exchange until secret-safe telemetry is established', async () => {
    const fetcher = vi.fn();
    const adapter = new InstagramAdapter(config, fetcher);
    await expect(
      adapter.beginPageSelection({
        code: 'code',
        codeVerifier: 'verifier',
        callbackUrl: 'https://app.example/cb',
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('returns only eligible Pages without credentials, and uses explicit Page choice to resolve the linked Instagram account', async () => {
    const permissions = [
      'pages_show_list',
      'pages_read_engagement',
      'instagram_basic',
      'instagram_content_publish',
    ];
    const data = [
      {
        id: '12',
        name: 'Page',
        tasks: ['CREATE_CONTENT'],
        instagram_business_account: { id: '34' },
        access_token: 'page-secret',
      },
      { id: '56', name: 'Unlinked', tasks: ['CREATE_CONTENT'] },
    ];
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ data }))
      .mockResolvedValueOnce(
        response({
          data: permissions.map((permission) => ({
            permission,
            status: 'granted',
          })),
        }),
      )
      .mockResolvedValueOnce(response({ data }))
      .mockResolvedValueOnce(response(data[0]));
    const adapter = new InstagramAdapter(config, fetcher);
    const pages = await adapter.listPages('user-secret');
    expect(pages).toEqual([{ id: '12', name: 'Page' }]);
    expect(JSON.stringify(pages)).not.toContain('secret');
    const identity = await adapter.selectPage('user-secret', '12', permissions);
    expect(identity).toMatchObject({
      providerAccountId: '34',
      accessToken: 'user-secret',
    });
  });
  it('rejects revoked permissions before account selection', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ data: [] }));
    const adapter = new InstagramAdapter(config, fetcher);
    await expect(
      adapter.selectPage('secret', '12', [
        'pages_show_list',
        'pages_read_engagement',
        'instagram_basic',
        'instagram_content_publish',
      ]),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
