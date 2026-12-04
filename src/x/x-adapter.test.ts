import { describe, expect, it, vi } from 'vitest';
import { XAdapter } from './x-adapter.js';

const config = { clientId: 'client-id', clientSecret: 'client-secret' };
const auth = {
  state: 'state',
  codeChallenge: 'challenge',
  callbackUrl: 'https://api.example/social-accounts/callback',
};

describe('X adapter', () => {
  it('uses PKCE, confidential token exchange and the authenticated user endpoint', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'access',
            refresh_token: 'refresh',
            expires_in: 7200,
            scope:
              'tweet.read tweet.write users.read offline.access media.write',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { id: '12345', name: 'Name', username: 'handle' },
          }),
          { status: 200 },
        ),
      );
    const adapter = new XAdapter(config, fetcher as never);
    const url = new URL(await adapter.authorizationUrl(auth));
    expect(url.searchParams.get('code_challenge')).toBe('challenge');
    expect(url.searchParams.get('scope')).toContain('media.write');
    const identity = await adapter.exchange({
      code: 'code',
      codeVerifier: 'verifier',
      callbackUrl: auth.callbackUrl,
    });
    expect(identity).toMatchObject({
      providerAccountId: '12345',
      accountHandle: 'handle',
      accessToken: 'access',
      refreshToken: 'refresh',
    });
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
      `Basic ${Buffer.from('client-id:client-secret').toString('base64')}`,
    );
    expect(String(fetcher.mock.calls[0][1].body)).toContain(
      'code_verifier=verifier',
    );
  });
  it('publishes a text post and preserves the returned post ID', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { id: '123456789' } }), {
        status: 201,
      }),
    );
    const result = await new XAdapter(config, fetcher as never).publish({
      accessToken: 'secret',
      text: 'Hello',
    });
    expect(result).toMatchObject({
      providerPostId: '123456789',
      permalink: 'https://x.com/i/web/status/123456789',
    });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
      text: 'Hello',
    });
  });
  it('uploads an approved still image and references its returned media ID', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: '999' } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: '123' } }), { status: 201 }),
      );
    await new XAdapter(config, fetcher as never).publish({
      accessToken: 'secret',
      text: 'Photo',
      image: { bytes: Buffer.from('image'), mimeType: 'image/png' },
    });
    expect(fetcher.mock.calls[0][0]).toBe('https://api.x.com/2/media/upload');
    expect(fetcher.mock.calls[0][1].body.get('media_category')).toBe(
      'tweet_image',
    );
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
      media: { media_ids: ['999'] },
    });
  });
  it('never blindly retries an uncertain post or treats pending media as ready', async () => {
    const network = vi.fn().mockRejectedValue(new Error('secret'));
    await expect(
      new XAdapter(config, network as never).publish({
        accessToken: 'secret',
        text: 'Hello',
      }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME', retryable: false });
    expect(network).toHaveBeenCalledTimes(1);
    const pending = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: { id: '999', processing_info: { state: 'pending' } },
        }),
        { status: 200 },
      ),
    );
    await expect(
      new XAdapter(config, pending as never).publish({
        accessToken: 'secret',
        text: 'Photo',
        image: { bytes: Buffer.from('image'), mimeType: 'image/png' },
      }),
    ).rejects.toMatchObject({
      code: 'MEDIA_PROCESSING',
      retryable: false,
      mediaId: '999',
    });
    expect(pending).toHaveBeenCalledTimes(1);
  });
  it('maps rate limits and expired credentials without leaking provider output', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('secret', {
          status: 429,
          headers: { 'retry-after': '30' },
        }),
      )
      .mockResolvedValueOnce(new Response('secret', { status: 401 }));
    const adapter = new XAdapter(config, fetcher as never);
    await expect(
      adapter.publish({ accessToken: 'secret', text: 'Hello' }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
      retryAfterSeconds: 30,
    });
    await expect(
      adapter.publish({ accessToken: 'secret', text: 'Hello' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', retryable: false });
  });
  it('returns refreshed tokens and treats an uncertain refresh as non-retryable', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'new-access',
            refresh_token: 'new-refresh',
            expires_in: 7200,
            scope: 'tweet.write',
          }),
          { status: 200 },
        ),
      )
      .mockRejectedValueOnce(new Error('network'));
    const adapter = new XAdapter(config, fetcher as never);
    expect(await adapter.refresh('old-refresh')).toMatchObject({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      permissions: ['tweet.write'],
    });
    expect(String(fetcher.mock.calls[0][1].body)).toContain(
      'grant_type=refresh_token',
    );
    await expect(adapter.refresh('old-refresh')).rejects.toMatchObject({
      code: 'UNKNOWN_OUTCOME',
      retryable: false,
    });
  });
});
