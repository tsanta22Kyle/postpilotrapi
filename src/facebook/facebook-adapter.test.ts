import { describe, expect, it, vi } from 'vitest';
import { FacebookAdapter } from './facebook-adapter.js';

const config = { appId: '12345', appSecret: 'app-secret', apiVersion: 'v27.0' };
const permissions = {
  data: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'].map(
    (permission) => ({ permission, status: 'granted' }),
  ),
};
const auth = {
  state: 'state-value',
  codeChallenge: 'challenge-value',
  callbackUrl: 'https://api.example/social-accounts/callback',
};

describe('Facebook Page adapter', () => {
  it('requires an explicit Page selection and never exposes Page tokens in the choices', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'user-token' }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(permissions), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { id: '123', name: 'First', tasks: ['CREATE_CONTENT'] },
              { id: '456', name: 'Second', tasks: ['MANAGE'] },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(permissions), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '456',
            name: 'Second',
            access_token: 'page-token',
            tasks: ['MANAGE'],
          }),
          { status: 200 },
        ),
      );
    const adapter = new FacebookAdapter(config, fetcher as never);
    const pending = await adapter.beginPageSelection({
      code: 'code',
      codeVerifier: 'verifier',
      callbackUrl: auth.callbackUrl,
    });
    expect(pending.pendingToken).toBe('user-token');
    expect(await adapter.listPages(pending.pendingToken)).toEqual([
      { id: '123', name: 'First' },
      { id: '456', name: 'Second' },
    ]);
    expect(
      await adapter.selectPage(
        pending.pendingToken,
        '456',
        pending.permissions,
      ),
    ).toMatchObject({ providerAccountId: '456', accessToken: 'page-token' });
    expect(String(fetcher.mock.calls[2][0])).not.toContain('access_token');
  });
  it('fails closed when pagination cannot be safely traversed', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [],
          paging: { next: 'https://evil.test/path' },
        }),
        { status: 200 },
      ),
    );
    await expect(
      new FacebookAdapter(config, fetcher as never).listPages('user-token'),
    ).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('uses only cursor pagination and rejects a mismatched selected Page', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: '123', name: 'First', tasks: ['CREATE_CONTENT'] }],
            paging: {
              next: 'https://evil.example/not-used',
              cursors: { after: 'cursor+1' },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: '456', name: 'Second', tasks: ['MANAGE'] }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(permissions), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '999',
            name: 'Wrong',
            access_token: 'secret',
            tasks: ['MANAGE'],
          }),
          { status: 200 },
        ),
      );
    const adapter = new FacebookAdapter(config, fetcher as never);
    expect(await adapter.listPages('user-token')).toHaveLength(2);
    expect(String(fetcher.mock.calls[1][0])).toContain('graph.facebook.com');
    expect(String(fetcher.mock.calls[1][0])).not.toContain('evil.example');
    await expect(
      adapter.selectPage(
        'user-token',
        '456',
        permissions.data.map((item) => item.permission),
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('publishes text and a single image using only the Page token', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '123_456' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '789', post_id: '123_789' }), {
          status: 200,
        }),
      );
    const adapter = new FacebookAdapter(config, fetcher as never);
    const text = await adapter.publish({
      pageId: '123',
      accessToken: 'page-token',
      text: 'Hello',
    });
    expect(text.providerPostId).toBe('123_456');
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://graph.facebook.com/v27.0/123/feed',
    );
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
      'Bearer page-token',
    );
    const image = await adapter.publish({
      pageId: '123',
      accessToken: 'page-token',
      text: 'Photo',
      image: { bytes: Buffer.from('image'), mimeType: 'image/png' },
    });
    expect(image.providerPostId).toBe('123_789');
    expect(fetcher.mock.calls[1][0]).toBe(
      'https://graph.facebook.com/v27.0/123/photos',
    );
    expect(fetcher.mock.calls[1][1].body.get('caption')).toBe('Photo');
  });
  it('does not retry uncertain publication outcomes or leak provider messages', async () => {
    const network = vi.fn().mockRejectedValue(new Error('sensitive secret'));
    const adapter = new FacebookAdapter(config, network as never);
    await expect(
      adapter.publish({ pageId: '123', accessToken: 'token', text: 'Hello' }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME', retryable: false });
    expect(network).toHaveBeenCalledTimes(1);
    const rejected = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: 190, message: 'sensitive token' } }),
          { status: 400 },
        ),
      );
    await expect(
      new FacebookAdapter(config, rejected as never).publish({
        pageId: '123',
        accessToken: 'token',
        text: 'Hello',
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', retryable: false });
  });
  it('maps rate limits and authorization errors even when Meta returns a non-JSON body', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('limited', {
          status: 429,
          headers: { 'retry-after': '12' },
        }),
      )
      .mockResolvedValueOnce(new Response('', { status: 401 }));
    const adapter = new FacebookAdapter(config, fetcher as never);
    await expect(
      adapter.publish({ pageId: '123', accessToken: 'token', text: 'Hello' }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
      retryAfterSeconds: 12,
    });
    await expect(
      adapter.publish({ pageId: '123', accessToken: 'token', text: 'Hello' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', retryable: false });
  });
});
