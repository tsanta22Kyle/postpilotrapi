import { describe, expect, it, vi } from 'vitest';
import { PinterestAdapter } from './pinterest-adapter.js';

const config = { clientId: '12345', clientSecret: 'server-secret' };
const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
describe('Pinterest adapter', () => {
  it('uses the documented confidential authorization-code flow and server-side token exchange', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          access_token: 'access-secret',
          refresh_token: 'refresh-secret',
          expires_in: 3600,
          scope:
            'user_accounts:read boards:read boards:write pins:read pins:write',
        }),
      )
      .mockResolvedValueOnce(
        json({
          id: '789',
          username: 'the-user',
          business_name: 'The Business',
          profile_image: 'https://i.pinimg.com/avatar.png',
        }),
      );
    const adapter = new PinterestAdapter(config, fetcher as never);
    const url = new URL(
      await adapter.authorizationUrl({
        state: 'opaque-state',
        codeChallenge: 'unused-challenge',
        callbackUrl: 'https://api.example/social-accounts/callback',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://www.pinterest.com/oauth/');
    expect(url.searchParams.get('state')).toBe('opaque-state');
    expect(url.searchParams.get('scope')?.split(',')).toEqual([
      'user_accounts:read',
      'boards:read',
      'boards:write',
      'pins:read',
      'pins:write',
    ]);
    const identity = await adapter.exchange({
      code: 'auth-code',
      codeVerifier: 'unused-verifier',
      callbackUrl: 'https://api.example/social-accounts/callback',
    });
    expect(identity).toMatchObject({
      providerAccountId: '789',
      displayName: 'The Business',
      accountHandle: 'the-user',
      accessToken: 'access-secret',
      refreshToken: 'refresh-secret',
      permissions: [
        'user_accounts:read',
        'boards:read',
        'boards:write',
        'pins:read',
        'pins:write',
      ],
    });
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://api.pinterest.com/v5/oauth/token',
    );
    expect(fetcher.mock.calls[0][1].headers.Authorization).toMatch(/^Basic /);
    expect(fetcher.mock.calls[0][1].body.toString()).toContain(
      'grant_type=authorization_code',
    );
    expect(fetcher.mock.calls[1][1].headers.Authorization).toBe(
      'Bearer access-secret',
    );
  });
  it('lists a single requested board page using Pinterest bookmarks', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(
      json({
        items: [{ id: '123', name: 'Summer', privacy: 'SECRET' }],
        bookmark: 'next+/=',
      }),
    );
    const adapter = new PinterestAdapter(config, fetcher as never);
    expect(
      await adapter.listBoards('token', {
        pageSize: 50,
        bookmark: 'previous+/=',
      }),
    ).toEqual({
      items: [{ id: '123', name: 'Summer', privacy: 'SECRET' }],
      bookmark: 'next+/=',
    });
    const url = new URL(fetcher.mock.calls[0][0]);
    expect(url.pathname).toBe('/v5/boards');
    expect(url.searchParams.get('bookmark')).toBe('previous+/=');
    expect(url.searchParams.get('page_size')).toBe('50');
  });
  it('requires a user-selected board and creates an image Pin with that exact board', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ id: '123', name: 'Board' }))
      .mockResolvedValueOnce(json({ id: '456', board_id: '123' }, 201));
    const adapter = new PinterestAdapter(config, fetcher as never);
    const result = await adapter.publish({
      accessToken: 'secret',
      boardId: '123',
      imageUrl: 'https://media.example/image.png',
      description: 'Caption',
    });
    expect(result).toEqual({
      providerPostId: '456',
      permalink: 'https://www.pinterest.com/pin/456/',
    });
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
      board_id: '123',
      description: 'Caption',
      media_source: {
        source_type: 'image_url',
        url: 'https://media.example/image.png',
      },
    });
    await expect(
      adapter.publish({
        accessToken: 'secret',
        boardId: '',
        imageUrl: 'https://media.example/image.png',
        description: 'Caption',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('does not retry a publication when the outcome is unknown and classifies rate limiting', async () => {
    const network = vi
      .fn()
      .mockResolvedValueOnce(json({ id: '123', name: 'Board' }))
      .mockRejectedValueOnce(new Error('network'));
    await expect(
      new PinterestAdapter(config, network as never).publish({
        accessToken: 'secret',
        boardId: '123',
        imageUrl: 'https://media.example/image.png',
        description: 'Caption',
      }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME', retryable: false });
    const limited = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429, { 'retry-after': '30' }));
    await expect(
      new PinterestAdapter(config, limited as never).listBoards('secret', {}),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
      retryAfterSeconds: 30,
    });
  });
  it('rotates a refresh token without placing credentials in the URL or error message', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(
      json({
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_in: 3600,
        scope: 'pins:write boards:read',
      }),
    );
    const adapter = new PinterestAdapter(config, fetcher as never);
    expect(await adapter.refresh('old-refresh')).toMatchObject({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      permissions: ['pins:write', 'boards:read'],
    });
    const [url, request] = fetcher.mock.calls[0];
    expect(url).toBe('https://api.pinterest.com/v5/oauth/token');
    expect(request.body.toString()).toContain('grant_type=refresh_token');
    const failure = vi.fn().mockRejectedValue(new Error('old-refresh'));
    await expect(
      new PinterestAdapter(config, failure as never).refresh('old-refresh'),
    ).rejects.toMatchObject({
      message: 'Pinterest UNKNOWN_OUTCOME',
      retryable: false,
    });
  });
  it('rejects invalid pagination, missing boards and unknown provider creation responses', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ id: '123' }))
      .mockResolvedValueOnce(json({ board_id: '123' }, 201));
    const adapter = new PinterestAdapter(config, fetcher as never);
    await expect(
      adapter.listBoards('token', { pageSize: 251 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      adapter.publish({
        accessToken: 'secret',
        boardId: '123',
        imageUrl: 'https://media.example/image.png',
        description: 'Caption',
      }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME', retryable: false });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not create a pin when the selected board is inaccessible or different', async () => {
    const denied = vi.fn().mockResolvedValueOnce(json({}, 403));
    await expect(
      new PinterestAdapter(config, denied as never).publish({
        accessToken: 'secret',
        boardId: '123',
        imageUrl: 'https://media.example/image.png',
        description: 'Caption',
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', retryable: false });
    expect(denied).toHaveBeenCalledTimes(1);
    const mismatch = vi
      .fn()
      .mockResolvedValueOnce(json({ id: '456', name: 'Board' }));
    await expect(
      new PinterestAdapter(config, mismatch as never).publish({
        accessToken: 'secret',
        boardId: '123',
        imageUrl: 'https://media.example/image.png',
        description: 'Caption',
      }),
    ).rejects.toMatchObject({ code: 'REJECTED', retryable: false });
    expect(mismatch).toHaveBeenCalledTimes(1);
  });
});
