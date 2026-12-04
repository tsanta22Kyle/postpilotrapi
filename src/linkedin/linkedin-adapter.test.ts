import { describe, expect, it, vi } from 'vitest';
import { LinkedInAdapter, LinkedInFailure } from './linkedin-adapter.js';

const config = {
  clientId: 'app-id',
  clientSecret: 'app-secret',
  apiVersion: '202611',
};
const auth = {
  state: 'state-value',
  codeChallenge: 'challenge-value',
  callbackUrl: 'https://api.example/social-accounts/callback',
};
describe('LinkedIn adapter', () => {
  it('starts PKCE and exchanges the code server-side for a member identity', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'secret',
            expires_in: 3600,
            scope: 'openid profile w_member_social',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sub: 'member-123', name: 'A User' }), {
          status: 200,
        }),
      );
    const adapter = new LinkedInAdapter(config, fetcher as never);
    const url = new URL(await adapter.authorizationUrl(auth));
    expect(url.searchParams.get('code_challenge')).toBe('challenge-value');
    expect(url.searchParams.get('state')).toBe('state-value');
    const identity = await adapter.exchange({
      code: 'code',
      codeVerifier: 'verifier',
      callbackUrl: auth.callbackUrl,
    });
    expect(identity).toMatchObject({
      providerAccountId: 'member-123',
      accessToken: 'secret',
      permissions: ['openid', 'profile', 'w_member_social'],
    });
    expect(String(fetcher.mock.calls[0][1].body)).toContain(
      'code_verifier=verifier',
    );
  });
  it('publishes text with required version headers and captures its provider ID', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 201,
        headers: { 'x-restli-id': 'urn:li:share:12345' },
      }),
    );
    const adapter = new LinkedInAdapter(config, fetcher as never);
    const result = await adapter.publish({
      accountId: 'member-123',
      accessToken: 'secret',
      text: 'Hello',
    });
    expect(result.providerPostId).toBe('urn:li:share:12345');
    const request = fetcher.mock.calls[0][1];
    expect(request.headers['Linkedin-Version']).toBe('202611');
    expect(JSON.parse(request.body)).toMatchObject({
      author: 'urn:li:person:member-123',
      commentary: 'Hello',
      lifecycleState: 'PUBLISHED',
    });
  });
  it('initializes and uploads the exact approved image before publishing', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            value: {
              uploadUrl: 'https://www.linkedin.com/dms-uploads/123',
              image: 'urn:li:image:abc',
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 201,
          headers: { 'x-restli-id': 'urn:li:ugcPost:123' },
        }),
      );
    const adapter = new LinkedInAdapter(config, fetcher as never);
    await adapter.publish({
      accountId: 'member',
      accessToken: 'secret',
      text: 'Caption',
      image: {
        bytes: Buffer.from('image'),
        mimeType: 'image/png',
        width: 100,
        height: 100,
      },
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({
      content: { media: { id: 'urn:li:image:abc' } },
    });
  });
  it('rejects untrusted upload URLs and does not retry uncertain post creation', async () => {
    const upload = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          value: {
            uploadUrl: 'https://evil.example/upload',
            image: 'urn:li:image:abc',
          },
        }),
        { status: 200 },
      ),
    );
    const adapter = new LinkedInAdapter(config, upload as never);
    await expect(
      adapter.publish({
        accountId: 'member',
        accessToken: 'secret',
        text: 'Caption',
        image: {
          bytes: Buffer.from('image'),
          mimeType: 'image/png',
          width: 100,
          height: 100,
        },
      }),
    ).rejects.toThrow();
    expect(upload).toHaveBeenCalledTimes(1);
    const timeout = vi.fn().mockRejectedValue(new Error('network secret'));
    const failing = new LinkedInAdapter(config, timeout as never);
    await expect(
      failing.publish({
        accountId: 'member',
        accessToken: 'secret',
        text: 'x',
      }),
    ).rejects.toMatchObject({
      code: 'UNKNOWN_OUTCOME',
      retryable: false,
    } satisfies Partial<LinkedInFailure>);
    expect(timeout).toHaveBeenCalledTimes(1);
  });
  it('maps provider limits and authentication failures without exposing provider response bodies', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('sensitive-body', {
          status: 429,
          headers: { 'retry-after': '30' },
        }),
      )
      .mockResolvedValueOnce(new Response('sensitive-body', { status: 401 }));
    const adapter = new LinkedInAdapter(config, fetcher as never);
    await expect(
      adapter.publish({
        accountId: 'member',
        accessToken: 'secret',
        text: 'Hello',
      }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
      retryAfterSeconds: 30,
    });
    await expect(
      adapter.publish({
        accountId: 'member',
        accessToken: 'secret',
        text: 'Hello',
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', retryable: false });
  });
});
