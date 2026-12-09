import { describe, it, expect, vi } from 'vitest';
import { TikTokAdapter } from './tiktok-adapter.js';
const config = {
  clientKey: 'key',
  clientSecret: 'secret',
  verifiedMediaPrefix: 'https://media.example.com/photos/',
};
const reply = (data: unknown) =>
  new Response(JSON.stringify({ data, error: { code: 'ok' } }), {
    status: 200,
  });
const creator = {
  creator_username: 'alice',
  creator_nickname: 'Alice',
  privacy_level_options: ['SELF_ONLY'],
  comment_disabled: false,
};
const input = {
  accessToken: 'token',
  confirmedCreatorUsername: 'alice',
  privacyLevel: 'SELF_ONLY' as const,
  disableComment: false,
  autoAddMusic: false,
  brandContent: false,
  brandOrganic: false,
  commercialContent: false,
  isAigc: false,
  consentConfirmed: true as const,
  musicUsageConfirmed: true as const,
  brandedPolicyConfirmed: false,
  coverIndex: 0,
  photos: [
    {
      url: 'https://media.example.com/photos/a.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 50,
      width: 800,
      height: 800,
    },
  ],
};
describe('TikTok adapter', () => {
  it('uses web authorization and state', async () => {
    const adapter = new TikTokAdapter(config);
    const url = new URL(
      await adapter.authorizationUrl({
        state: 'state',
        codeChallenge: 'ignored',
        callbackUrl: 'https://app.example.com/callback',
      }),
    );
    expect(url.searchParams.get('scope')).toBe('user.info.basic,video.publish');
    expect(url.searchParams.get('state')).toBe('state');
    expect(url.searchParams.has('code_challenge')).toBe(false);
  });
  it('exchanges code and checks identity', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'access',
            refresh_token: 'refresh',
            open_id: 'id',
            expires_in: 3600,
            scope: 'user.info.basic,video.publish',
          }),
        ),
      )
      .mockResolvedValueOnce(
        reply({ user: { open_id: 'id', display_name: 'Alice' } }),
      );
    const adapter = new TikTokAdapter(config, fetchMock);
    const result = await adapter.exchange({
      code: 'code',
      codeVerifier: 'ignored',
      callbackUrl: 'https://app.example.com/callback',
    });
    expect(result.providerAccountId).toBe('id');
    expect(String(fetchMock.mock.calls[0][1].body)).not.toContain(
      'code_verifier',
    );
  });
  it('posts the explicitly confirmed photo and returns a pending publication', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(creator))
      .mockResolvedValueOnce(reply({ publish_id: 'pub' }));
    const adapter = new TikTokAdapter(config, fetchMock);
    expect(await adapter.publishPhoto(input)).toEqual({
      publishId: 'pub',
      status: 'PROCESSING',
    });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.post_info.privacy_level).toBe('SELF_ONLY');
    expect(body.post_info.disable_comment).toBe(false);
    expect(body.source_info.photo_images).toEqual([input.photos[0].url]);
  });
  it('rejects unsafe media and absent consent before requests', async () => {
    const fetchMock = vi.fn();
    const adapter = new TikTokAdapter(config, fetchMock);
    await expect(
      adapter.publishPhoto({ ...input, consentConfirmed: false as true }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      adapter.publishPhoto({
        ...input,
        photos: [
          {
            ...input.photos[0],
            url: 'https://media.example.com/photos-evil/a.jpg',
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('rejects changed creator settings', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(reply({ ...creator, comment_disabled: true }));
    await expect(
      new TikTokAdapter(config, fetchMock).publishPhoto(input),
    ).rejects.toMatchObject({ code: 'REJECTED' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('does not retry an uncertain publication', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(creator))
      .mockRejectedValueOnce(new Error('secret'));
    await expect(
      new TikTokAdapter(config, fetchMock).publishPhoto(input),
    ).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME', retryable: false });
  });
  it('reads status without claiming publication prematurely', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(reply({ status: 'PROCESSING_DOWNLOAD' }));
    expect(
      await new TikTokAdapter(config, fetchMock).status('token', 'pub'),
    ).toEqual({
      status: 'PROCESSING_DOWNLOAD',
      postIds: [],
    });
  });
});
