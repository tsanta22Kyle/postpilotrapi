import type {
  ProviderIdentity,
  SocialProvider,
} from '../social-accounts/social-provider.js';

export type XFailureCode =
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'REJECTED'
  | 'UNAVAILABLE'
  | 'UNKNOWN_OUTCOME'
  | 'MEDIA_PROCESSING';
/** Classify X failures without exposing provider response details. */
export class XFailure extends Error {
  constructor(
    readonly code: XFailureCode,
    readonly retryable: boolean,
    readonly retryAfterSeconds?: number,
    readonly mediaId?: string,
  ) {
    super(`X ${code}`);
  }
}
export interface XConfig {
  clientId: string;
  clientSecret: string;
}
export interface XPublication {
  accessToken: string;
  text: string;
  image?: { bytes: Uint8Array; mimeType: string };
}
type TokenPayload = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
};

type MediaUploadResponse = {
  data?: { id?: unknown; processing_info?: { state?: unknown } };
};

/** Reject unfinished or unsuccessful media while retaining its identifier. */
function assertMediaReady(
  processing: { state?: unknown } | undefined,
  mediaId: string,
): void {
  const state = processing?.state;
  if (!processing || state === 'succeeded') return;
  if (state === 'pending' || state === 'in_progress')
    throw new XFailure('MEDIA_PROCESSING', false, undefined, mediaId);
  throw new XFailure('REJECTED', false);
}

/** Verify the uploaded media identifier and preserve pending-processing details. */
function parseUploadedMedia(result: MediaUploadResponse): string {
  if (
    !result ||
    typeof result.data?.id !== 'string' ||
    !/^\d+$/.test(result.data.id)
  )
    throw new XFailure('REJECTED', false);
  const mediaId = result.data.id;
  assertMediaReady(result.data.processing_info, mediaId);
  return mediaId;
}

/** Require an unambiguous created post identifier from X. */
function parsePublishedPostId(
  response: Response,
  result: { data?: { id?: unknown } },
): string {
  if (
    response.status !== 201 ||
    !result ||
    typeof result.data?.id !== 'string' ||
    !/^\d+$/.test(result.data.id)
  )
    throw new XFailure('UNKNOWN_OUTCOME', false);
  return result.data.id;
}

/** Validate authentication and content before initiating publication. */
function validatePublication(input: XPublication): void {
  if (
    typeof input.accessToken !== 'string' ||
    !input.accessToken ||
    typeof input.text !== 'string' ||
    input.text.length > 25000 ||
    (!input.text.trim() && !input.image)
  )
    throw new XFailure('INVALID_INPUT', false);
}

/** Validate the member profile returned after an OAuth token exchange. */
function parseMemberProfile(result: {
  data?: { id?: unknown; name?: unknown; username?: unknown };
}): { id: string; name: string; username: string } {
  if (
    !result ||
    typeof result.data?.id !== 'string' ||
    !/^\d+$/.test(result.data.id) ||
    typeof result.data.name !== 'string' ||
    !result.data.name.trim() ||
    typeof result.data.username !== 'string' ||
    !/^[A-Za-z0-9_]{1,15}$/.test(result.data.username)
  )
    throw new XFailure('REJECTED', false);
  return {
    id: result.data.id,
    name: result.data.name,
    username: result.data.username,
  };
}

/** Check that a token lifetime is finite and within the accepted bound. */
function validTokenLifetime(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 315360000
  );
}

/** Validate a token response, treating refresh failures as potentially ambiguous. */
function assertTokenPayload(
  data: TokenPayload,
  refresh: boolean,
): asserts data is TokenPayload & { access_token: string; expires_in: number } {
  if (
    !data ||
    typeof data.access_token !== 'string' ||
    !data.access_token ||
    !validTokenLifetime(data.expires_in) ||
    (data.refresh_token !== undefined &&
      (typeof data.refresh_token !== 'string' || !data.refresh_token))
  )
    throw new XFailure(refresh ? 'UNKNOWN_OUTCOME' : 'REJECTED', false);
}

/** The caller must enforce authorization, durable attempt fencing and duplicate protection. */
export class XAdapter implements SocialProvider {
  constructor(
    private readonly config: XConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (
      !/^[A-Za-z0-9._~-]+$/.test(config.clientId) ||
      !/^[A-Za-z0-9._~-]+$/.test(config.clientSecret)
    )
      throw new Error('Invalid X configuration');
  }
  /** Build the X authorization URL with the requested PKCE challenge. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    callbackUrl: string;
  }): Promise<string> {
    const url = new URL('https://x.com/i/oauth2/authorize');
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: this.config.clientId,
      redirect_uri: input.callbackUrl,
      state: input.state,
      scope: 'tweet.read tweet.write users.read offline.access media.write',
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }
  /** Build the OAuth client authorization header. */
  private basic(): string {
    return `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}`;
  }
  /** Classify HTTP failures and preserve uncertain publication outcomes. */
  private rejectResponse(
    response: Response,
    uncertainOnFailure: boolean,
  ): never {
    const seconds = Number(response.headers.get('retry-after'));
    const retryAfter =
      Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
    if (response.status === 401 || response.status === 403)
      throw new XFailure('UNAUTHORIZED', false);
    if (response.status === 429)
      throw new XFailure('RATE_LIMITED', true, retryAfter);
    if (response.status >= 500)
      throw new XFailure(
        uncertainOnFailure ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !uncertainOnFailure,
      );
    throw new XFailure('REJECTED', false);
  }

  /** Send an X API request and classify potentially uncertain outcomes. */
  private async request(
    url: string,
    options: RequestInit,
    uncertainOnFailure = false,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new XFailure(
        uncertainOnFailure ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !uncertainOnFailure,
      );
    }
    if (!response.ok) this.rejectResponse(response, uncertainOnFailure);
    return response;
  }
  /** Exchange or refresh tokens and validate the provider response. */
  private async token(
    body: URLSearchParams,
    refresh: boolean,
  ): Promise<{
    accessToken: string;
    refreshToken: string | null;
    expiresAt: Date;
    permissions: string[];
  }> {
    const response = await this.request(
      'https://api.x.com/2/oauth2/token',
      {
        method: 'POST',
        headers: {
          Authorization: this.basic(),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      },
      refresh,
    );
    let data: TokenPayload;
    try {
      data = await response.json();
    } catch {
      throw new XFailure(refresh ? 'UNKNOWN_OUTCOME' : 'REJECTED', false);
    }
    assertTokenPayload(data, refresh);
    return {
      accessToken: data.access_token,
      refreshToken:
        typeof data.refresh_token === 'string' ? data.refresh_token : null,
      expiresAt: new Date(Date.now() + data.expires_in * 1000),
      permissions:
        typeof data.scope === 'string'
          ? data.scope.split(/\s+/).filter(Boolean)
          : [],
    };
  }
  /** Exchange the authorization code and retrieve the authenticated account. */
  async exchange(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<ProviderIdentity> {
    const tokens = await this.token(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        code_verifier: input.codeVerifier,
        redirect_uri: input.callbackUrl,
      }),
      false,
    );
    const response = await this.request('https://api.x.com/2/users/me', {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    let result: { data?: { id?: unknown; name?: unknown; username?: unknown } };
    try {
      result = await response.json();
    } catch {
      throw new XFailure('REJECTED', false);
    }
    const profile = parseMemberProfile(result);
    return {
      providerAccountId: profile.id,
      displayName: profile.name,
      accountHandle: profile.username,
      ...tokens,
    };
  }
  /** Refresh tokens can rotate: the caller must serialize refresh and persist replacement tokens atomically. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async refresh(refreshToken: string) {
    if (!refreshToken || typeof refreshToken !== 'string')
      throw new XFailure('INVALID_INPUT', false);
    return this.token(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      true,
    );
  }
  /** Validate and upload media before creating the post. */
  private async uploadImage(
    image: NonNullable<XPublication['image']>,
    accessToken: string,
  ): Promise<string> {
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(image.mimeType) ||
      !(image.bytes instanceof Uint8Array) ||
      !image.bytes.length ||
      image.bytes.length > 5_000_000
    )
      throw new XFailure('INVALID_INPUT', false);
    const body = new FormData();
    body.set(
      'media',
      new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }),
      'image',
    );
    body.set('media_category', 'tweet_image');
    const response = await this.request('https://api.x.com/2/media/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body,
    });
    let result: MediaUploadResponse;
    try {
      result = await response.json();
    } catch {
      throw new XFailure('REJECTED', false);
    }
    return parseUploadedMedia(result);
  }

  /** Publish text or media and return the post identifier and link. */
  async publish(
    input: XPublication,
  ): Promise<{ providerPostId: string; permalink: string }> {
    validatePublication(input);
    let mediaId: string | undefined;
    if (input.image)
      mediaId = await this.uploadImage(input.image, input.accessToken);
    const body = {
      ...(input.text ? { text: input.text } : {}),
      ...(mediaId ? { media: { media_ids: [mediaId] } } : {}),
    };
    const response = await this.request(
      'https://api.x.com/2/tweets',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
      true,
    );
    let result: { data?: { id?: unknown } };
    try {
      result = await response.json();
    } catch {
      throw new XFailure('UNKNOWN_OUTCOME', false);
    }
    const postId = parsePublishedPostId(response, result);
    return {
      providerPostId: postId,
      permalink: `https://x.com/i/web/status/${postId}`,
    };
  }
}
