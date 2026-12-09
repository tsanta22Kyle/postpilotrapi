import type {
  ProviderIdentity,
  SocialProvider,
} from '../social-accounts/social-provider.js';

/** Classify TikTok failures without exposing provider response details. */
export class TikTokFailure extends Error {
  constructor(
    readonly code:
      | 'INVALID_INPUT'
      | 'REJECTED'
      | 'UNAUTHORIZED'
      | 'RATE_LIMITED'
      | 'UNAVAILABLE'
      | 'UNKNOWN_OUTCOME',
    readonly retryable: boolean,
  ) {
    super(`TikTok ${code}`);
  }
}
export interface TikTokConfig {
  clientKey: string;
  clientSecret: string;
  verifiedMediaPrefix: string;
}
export type Privacy =
  | 'PUBLIC_TO_EVERYONE'
  | 'MUTUAL_FOLLOW_FRIENDS'
  | 'FOLLOWER_OF_CREATOR'
  | 'SELF_ONLY';
export interface PhotoPublication {
  accessToken: string;
  confirmedCreatorUsername: string;
  privacyLevel: Privacy;
  disableComment: boolean;
  autoAddMusic: boolean;
  brandContent: boolean;
  brandOrganic: boolean;
  commercialContent: boolean;
  isAigc: boolean;
  consentConfirmed: true;
  musicUsageConfirmed: true;
  brandedPolicyConfirmed: boolean;
  coverIndex: number;
  title?: string;
  description?: string;
  photos: Array<{
    url: string;
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
  }>;
}
const API = 'https://open.tiktokapis.com/v2';
const privacy = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
];
function string(value: unknown, max = 8192): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}
/** Accept HTTPS callback URLs without credentials, query or fragment. */
function callback(value: string): boolean {
  try {
    const parsedUrl = new URL(value);
    return (
      parsedUrl.protocol === 'https:' &&
      !parsedUrl.username &&
      !parsedUrl.password &&
      !parsedUrl.search &&
      !parsedUrl.hash
    );
  } catch {
    return false;
  }
}
function auth(token: string) {
  if (!string(token) || /\s/.test(token))
    throw new TikTokFailure('INVALID_INPUT', false);
  return { Authorization: `Bearer ${token}` };
}

/** Ignore optional avatars unless they are credential-free HTTPS URLs. */
function safeAvatarUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password)
      return parsed.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

/** TikTok accepts photos whose two pixel dimensions fit its size limit. */
function hasValidPhotoDimensions(width: number, height: number): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= 1080 &&
    height <= 1080
  );
}

/** Verify the fields needed to use a newly issued OAuth token. */
function assertTokenResponse(
  result: Record<string, unknown>,
): asserts result is Record<string, unknown> & {
  access_token: string;
  open_id: string;
  scope: string;
  expires_in: number;
} {
  if (
    !string(result.access_token) ||
    !string(result.open_id, 255) ||
    !string(result.scope, 4096) ||
    !Number.isSafeInteger(result.expires_in) ||
    (result.expires_in as number) <= 0 ||
    (result.expires_in as number) > 315576000 ||
    (result.refresh_token !== undefined && !string(result.refresh_token))
  )
    throw new TikTokFailure('UNKNOWN_OUTCOME', false);
}

/** Validate TikTok creator capabilities before offering publication choices. */
function parseCreatorInfo(data: Record<string, unknown>) {
  if (
    !string(data.creator_username, 255) ||
    !string(data.creator_nickname, 255) ||
    typeof data.comment_disabled !== 'boolean' ||
    !Array.isArray(data.privacy_level_options) ||
    !data.privacy_level_options.length ||
    data.privacy_level_options.some(
      (v: unknown) => typeof v !== 'string' || !privacy.includes(v),
    )
  )
    throw new TikTokFailure('UNAVAILABLE', false);
  return {
    username: data.creator_username,
    nickname: data.creator_nickname,
    privacyOptions: data.privacy_level_options as Privacy[],
    commentDisabled: data.comment_disabled,
  };
}

/** Provide TikTok OAuth and photo publishing operations. */
export class TikTokAdapter implements SocialProvider {
  private readonly prefix: URL;
  constructor(
    private readonly config: TikTokConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (
      !config ||
      !string(config.clientKey, 255) ||
      !string(config.clientSecret, 4096) ||
      !callback(config.verifiedMediaPrefix)
    )
      throw new Error('Invalid TikTok configuration');
    this.prefix = new URL(config.verifiedMediaPrefix);
    if (
      !this.prefix.pathname.endsWith('/') ||
      /%(?:2f|5c|25)/i.test(this.prefix.pathname)
    )
      throw new Error('Invalid TikTok configuration');
  }
  /** Build the TikTok authorization URL with validated OAuth inputs. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    callbackUrl: string;
  }): Promise<string> {
    if (!input || !string(input.state, 1024) || !callback(input.callbackUrl))
      throw new TikTokFailure('INVALID_INPUT', false);
    const url = new URL('https://www.tiktok.com/v2/auth/authorize/');
    url.search = new URLSearchParams({
      client_key: this.config.clientKey,
      scope: 'user.info.basic,video.publish',
      response_type: 'code',
      redirect_uri: input.callbackUrl,
      state: input.state,
    }).toString();
    return url.toString();
  }
  /** Reject malformed or unsuccessful TikTok error envelopes. */
  private assertResponseError(
    data: Record<string, unknown>,
    effect: boolean,
  ): void {
    const error = data.error as Record<string, unknown> | undefined;
    if (!error || typeof error !== 'object' || typeof error.code !== 'string')
      throw new TikTokFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    if (error.code === 'ok') return;
    if (error.code === 'rate_limit_exceeded')
      throw new TikTokFailure('RATE_LIMITED', true);
    throw new TikTokFailure('REJECTED', false);
  }

  /** Validate TikTok response envelopes and preserve uncertain outcomes. */
  private parseResponseData(
    data: Record<string, unknown>,
    effect: boolean,
    envelope: boolean,
  ): Record<string, unknown> {
    if (!envelope) {
      if ('error' in data) throw new TikTokFailure('REJECTED', false);
      return data;
    }
    this.assertResponseError(data, effect);
    if (!data.data || typeof data.data !== 'object' || Array.isArray(data.data))
      throw new TikTokFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    return data.data as Record<string, unknown>;
  }

  /** Classify HTTP errors without retrying effects whose outcome is uncertain. */
  private assertSuccessfulResponse(response: Response, effect: boolean): void {
    if (response.ok) return;
    if (response.status === 429) throw new TikTokFailure('RATE_LIMITED', true);
    if (response.status === 401 || response.status === 403)
      throw new TikTokFailure('UNAUTHORIZED', false);
    if (response.status >= 500)
      throw new TikTokFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    throw new TikTokFailure('REJECTED', false);
  }

  /** Decode an object response while preserving uncertain effect outcomes. */
  private async parseJsonResponse(
    response: Response,
    effect: boolean,
  ): Promise<Record<string, unknown>> {
    try {
      const parsed: unknown = await response.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error();
      return parsed as Record<string, unknown>;
    } catch {
      throw new TikTokFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    }
  }

  /** Send one request and validate its HTTP response and API envelope. */
  private async request(
    path: string,
    init: RequestInit,
    effect: boolean,
    envelope = true,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetcher(`${API}${path}`, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new TikTokFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    }
    this.assertSuccessfulResponse(response, effect);
    const data = await this.parseJsonResponse(response, effect);
    return this.parseResponseData(data, effect, envelope);
  }
  /** Request an OAuth token and validate the returned credentials. */
  private async token(params: URLSearchParams) {
    params.set('client_key', this.config.clientKey);
    params.set('client_secret', this.config.clientSecret);
    const result = await this.request(
      '/oauth/token/',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
      },
      true,
      false,
    );
    assertTokenResponse(result);
    return {
      accessToken: result.access_token,
      openId: result.open_id,
      ...(result.refresh_token
        ? { refreshToken: result.refresh_token as string }
        : {}),
      expiresAt: new Date(Date.now() + (result.expires_in as number) * 1000),
      permissions: result.scope.split(',').filter(Boolean),
    };
  }
  /** Exchange the authorization code and retrieve the connected creator identity. */
  async exchange(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<ProviderIdentity> {
    if (!input || !string(input.code, 4096) || !callback(input.callbackUrl))
      throw new TikTokFailure('INVALID_INPUT', false);
    const token = await this.token(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: input.callbackUrl,
      }),
    );
    const result = await this.request(
      '/user/info/?fields=open_id,avatar_url,display_name',
      { method: 'GET', headers: auth(token.accessToken) },
      false,
    );
    const user = result.user as Record<string, unknown> | undefined;
    if (
      !user ||
      user.open_id !== token.openId ||
      !string(user.display_name, 255)
    )
      throw new TikTokFailure('UNAVAILABLE', false);
    const avatarUrl = safeAvatarUrl(user.avatar_url);
    return {
      providerAccountId: token.openId,
      displayName: user.display_name,
      ...(avatarUrl ? { avatarUrl } : {}),
      accessToken: token.accessToken,
      ...(token.refreshToken ? { refreshToken: token.refreshToken } : {}),
      expiresAt: token.expiresAt,
      permissions: token.permissions,
    };
  }
  /** Refresh TikTok credentials using the supplied refresh token. */
  async refresh(refreshToken: string) {
    if (!string(refreshToken) || /\s/.test(refreshToken))
      throw new TikTokFailure('INVALID_INPUT', false);
    const { openId: _openId, ...token } = await this.token(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    );
    return token;
  }
  /** Retrieve the creator privacy and comment settings required before publication. */
  async creatorInfo(accessToken: string) {
    const data = await this.request(
      '/post/publish/creator_info/query/',
      {
        method: 'POST',
        headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
        body: '{}',
      },
      false,
    );
    return parseCreatorInfo(data);
  }
  /** Restrict media URLs to the verified prefix without encoded path escapes. */
  private mediaUrl(value: string): boolean {
    try {
      if (!string(value)) return false;
      const parsedUrl = new URL(value);
      if (/%(?:2f|5c|25)/i.test(parsedUrl.pathname)) return false;
      return (
        parsedUrl.protocol === 'https:' &&
        !parsedUrl.username &&
        !parsedUrl.password &&
        !parsedUrl.hash &&
        parsedUrl.origin === this.prefix.origin &&
        parsedUrl.pathname.startsWith(this.prefix.pathname)
      );
    } catch {
      return false;
    }
  }
  /** Check media constraints before asking TikTok to fetch a photo. */
  private invalidPhoto(photo: PhotoPublication['photos'][number]): boolean {
    return (
      !photo ||
      !this.mediaUrl(photo.url) ||
      !['image/jpeg', 'image/webp'].includes(photo.mimeType) ||
      !Number.isSafeInteger(photo.sizeBytes) ||
      photo.sizeBytes <= 0 ||
      photo.sizeBytes > 20000000 ||
      !hasValidPhotoDimensions(photo.width, photo.height)
    );
  }

  /** Require explicit consent and consistent commercial-content disclosures. */
  private invalidPublicationChoices(input: PhotoPublication): boolean {
    return (
      [
        'disableComment',
        'autoAddMusic',
        'brandContent',
        'brandOrganic',
        'commercialContent',
        'isAigc',
        'brandedPolicyConfirmed',
      ].some(
        (key) => typeof input[key as keyof PhotoPublication] !== 'boolean',
      ) ||
      input.consentConfirmed !== true ||
      input.musicUsageConfirmed !== true ||
      input.commercialContent !== (input.brandContent || input.brandOrganic) ||
      (input.brandContent &&
        (!input.brandedPolicyConfirmed || input.privacyLevel === 'SELF_ONLY'))
    );
  }

  /** Validate the optional text attached to a photo publication. */
  private invalidPublicationText(input: PhotoPublication): boolean {
    return (
      (input.title !== undefined &&
        (typeof input.title !== 'string' || input.title.length > 90)) ||
      (input.description !== undefined &&
        (typeof input.description !== 'string' ||
          input.description.length > 4000))
    );
  }

  /** Validate the photo collection and selected cover before making requests. */
  private invalidPhotoCollection(input: PhotoPublication): boolean {
    return (
      !Array.isArray(input.photos) ||
      input.photos.length < 1 ||
      input.photos.length > 35 ||
      !Number.isInteger(input.coverIndex) ||
      input.coverIndex < 0 ||
      input.coverIndex >= input.photos.length ||
      this.invalidPublicationText(input) ||
      input.photos.some((photo) => this.invalidPhoto(photo))
    );
  }

  /** Reject an invalid publication before loading creator permissions. */
  private validatePhotoPublication(input: PhotoPublication): void {
    if (
      !input ||
      !string(input.confirmedCreatorUsername, 255) ||
      !privacy.includes(input.privacyLevel) ||
      this.invalidPublicationChoices(input) ||
      this.invalidPhotoCollection(input)
    )
      throw new TikTokFailure('INVALID_INPUT', false);
  }

  /** Submit validated photos and creator choices for direct publication. */
  async publishPhoto(
    input: PhotoPublication,
  ): Promise<{ publishId: string; status: 'PROCESSING' }> {
    this.validatePhotoPublication(input);
    const headers = auth(input.accessToken);
    const creator = await this.creatorInfo(input.accessToken);
    if (
      creator.username !== input.confirmedCreatorUsername ||
      !creator.privacyOptions.includes(input.privacyLevel) ||
      (creator.commentDisabled && !input.disableComment)
    )
      throw new TikTokFailure('REJECTED', false);
    const result = await this.request(
      '/post/publish/content/init/',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          post_info: {
            ...(input.title === undefined ? {} : { title: input.title }),
            ...(input.description === undefined
              ? {}
              : { description: input.description }),
            privacy_level: input.privacyLevel,
            disable_comment: input.disableComment,
            auto_add_music: input.autoAddMusic,
            brand_content_toggle: input.brandContent,
            brand_organic_toggle: input.brandOrganic,
          },
          source_info: {
            source: 'PULL_FROM_URL',
            photo_cover_index: input.coverIndex,
            photo_images: input.photos.map((p) => p.url),
          },
          post_mode: 'DIRECT_POST',
          media_type: 'PHOTO',
          is_aigc: input.isAigc,
        }),
      },
      true,
    );
    if (!string(result.publish_id, 255))
      throw new TikTokFailure('UNKNOWN_OUTCOME', false);
    return { publishId: result.publish_id, status: 'PROCESSING' };
  }
  /** Fetch the processing state of a submitted TikTok publication. */
  async status(accessToken: string, publishId: string) {
    if (!string(publishId, 255))
      throw new TikTokFailure('INVALID_INPUT', false);
    const data = await this.request(
      '/post/publish/status/fetch/',
      {
        method: 'POST',
        headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify({ publish_id: publishId }),
      },
      false,
    );
    const statuses = [
      'PROCESSING_UPLOAD',
      'PROCESSING_DOWNLOAD',
      'SEND_TO_USER_INBOX',
      'PUBLISH_COMPLETE',
      'FAILED',
    ];
    if (
      typeof data.status !== 'string' ||
      !statuses.includes(data.status) ||
      (data.publicaly_available_post_id !== undefined &&
        (!Array.isArray(data.publicaly_available_post_id) ||
          data.publicaly_available_post_id.some(
            (x: unknown) => !string(x, 255),
          )))
    )
      throw new TikTokFailure('UNAVAILABLE', false);
    return {
      status: data.status,
      postIds: (data.publicaly_available_post_id as string[] | undefined) ?? [],
    };
  }
}
