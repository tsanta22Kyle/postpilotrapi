import type {
  ProviderIdentity,
  SocialProvider,
} from '../social-accounts/social-provider.js';

export type LinkedInFailureCode =
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'REJECTED'
  | 'UNAVAILABLE'
  | 'UNKNOWN_OUTCOME';
/** Classify LinkedIn failures without exposing provider response details. */
export class LinkedInFailure extends Error {
  constructor(
    readonly code: LinkedInFailureCode,
    readonly retryable: boolean,
    readonly retryAfterSeconds?: number,
  ) {
    super(`LinkedIn ${code}`);
  }
}
export interface LinkedInConfig {
  clientId: string;
  clientSecret: string;
  apiVersion: string;
}
export interface LinkedInPublication {
  accountId: string;
  accessToken: string;
  text: string;
  image?: {
    bytes: Uint8Array;
    mimeType: string;
    width: number;
    height: number;
  };
}

type LinkedInToken = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
};

/** Validate the access token and its lifetime before using it. */
function assertLinkedInToken(
  token: LinkedInToken,
): asserts token is LinkedInToken & {
  access_token: string;
  expires_in: number;
} {
  if (
    !token ||
    typeof token.access_token !== 'string' ||
    !token.access_token ||
    typeof token.expires_in !== 'number' ||
    !Number.isFinite(token.expires_in) ||
    token.expires_in <= 0 ||
    token.expires_in > 315360000
  )
    throw new LinkedInFailure('REJECTED', false);
}

type LinkedInProfile = { sub?: unknown; name?: unknown; picture?: unknown };

/** Validate the profile returned for the authenticated LinkedIn member. */
function assertLinkedInProfile(
  profile: LinkedInProfile,
): asserts profile is LinkedInProfile & { sub: string; name: string } {
  if (
    !profile ||
    typeof profile.sub !== 'string' ||
    !/^[A-Za-z0-9_-]{1,256}$/.test(profile.sub) ||
    typeof profile.name !== 'string' ||
    !profile.name.trim()
  )
    throw new LinkedInFailure('REJECTED', false);
}

/** Reject images that exceed LinkedIn's supported type and size limits. */
function validateUploadImage(
  image: NonNullable<LinkedInPublication['image']>,
): void {
  if (
    !['image/jpeg', 'image/png', 'image/gif'].includes(image.mimeType) ||
    !Number.isSafeInteger(image.width) ||
    !Number.isSafeInteger(image.height) ||
    image.width < 1 ||
    image.height < 1 ||
    image.width * image.height >= 36152320 ||
    !image.bytes.length ||
    image.bytes.length > 20 * 1024 * 1024
  )
    throw new LinkedInFailure('INVALID_INPUT', false);
}

/** Restrict the provider-issued upload URL to LinkedIn's upload endpoint. */
function parseUploadUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new LinkedInFailure('REJECTED', false);
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'www.linkedin.com' ||
    url.port ||
    !url.pathname.startsWith('/dms-uploads/') ||
    url.username ||
    url.password
  )
    throw new LinkedInFailure('REJECTED', false);
  return url;
}

/** Validate the author and text before making any publication request. */
function validatePublication(input: LinkedInPublication): void {
  if (
    !/^[A-Za-z0-9_-]{1,256}$/.test(input.accountId) ||
    !input.accessToken ||
    typeof input.text !== 'string' ||
    input.text.length > 3000 ||
    (!input.text.trim() && !input.image)
  )
    throw new LinkedInFailure('INVALID_INPUT', false);
}

/** Verify the created post identifier before returning a permanent link. */
function parsePublishedPostId(response: Response): string {
  const id = response.headers.get('x-restli-id');
  if (
    response.status !== 201 ||
    !id ||
    !/^urn:li:(?:share|ugcPost):[0-9]+$/.test(id)
  )
    throw new LinkedInFailure('UNKNOWN_OUTCOME', false);
  return id;
}

/** The caller must persist dispatch/attempt state and prevent duplicate or uncertain sends. */
export class LinkedInAdapter implements SocialProvider {
  constructor(
    private readonly config: LinkedInConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (
      !config.clientId ||
      !config.clientSecret ||
      !/^20\d{2}(0[1-9]|1[0-2])$/.test(config.apiVersion)
    )
      throw new Error('Invalid LinkedIn configuration');
  }
  /** Build the LinkedIn authorization URL with the requested PKCE challenge. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    callbackUrl: string;
  }): Promise<string> {
    const url = new URL('https://www.linkedin.com/oauth/v2/authorization');
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: this.config.clientId,
      redirect_uri: input.callbackUrl,
      state: input.state,
      scope: 'openid profile w_member_social',
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }
  /** Classify HTTP failures without retrying uncertain post creation. */
  private rejectResponse(response: Response, creatingPost: boolean): never {
    const seconds = Number(response.headers.get('retry-after'));
    const retryAfter =
      Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
    if (response.status === 401 || response.status === 403)
      throw new LinkedInFailure('UNAUTHORIZED', false);
    if (response.status === 429)
      throw new LinkedInFailure('RATE_LIMITED', true, retryAfter);
    if (response.status >= 500)
      throw new LinkedInFailure(
        creatingPost ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !creatingPost,
      );
    throw new LinkedInFailure('REJECTED', false);
  }

  /** Send a LinkedIn request and classify failures according to whether a post may have been created. */
  private async request(
    url: string,
    options: RequestInit,
    creatingPost = false,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new LinkedInFailure(
        creatingPost ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !creatingPost,
      );
    }
    if (!response.ok) this.rejectResponse(response, creatingPost);
    return response;
  }
  /** Build authenticated LinkedIn REST request headers. */
  private headers(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      'Linkedin-Version': this.config.apiVersion,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    };
  }
  /** Exchange the authorization code and retrieve the authenticated member profile. */
  async exchange(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<ProviderIdentity> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.callbackUrl,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
    });
    const tokenResponse = await this.request(
      'https://www.linkedin.com/oauth/v2/accessToken',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      },
    );
    let token: LinkedInToken;
    try {
      token = await tokenResponse.json();
    } catch {
      throw new LinkedInFailure('REJECTED', false);
    }
    assertLinkedInToken(token);
    const profileResponse = await this.request(
      'https://api.linkedin.com/v2/userinfo',
      { headers: { Authorization: `Bearer ${token.access_token}` } },
    );
    let profile: LinkedInProfile;
    try {
      profile = await profileResponse.json();
    } catch {
      throw new LinkedInFailure('REJECTED', false);
    }
    assertLinkedInProfile(profile);
    return {
      providerAccountId: profile.sub,
      displayName: profile.name,
      avatarUrl: typeof profile.picture === 'string' ? profile.picture : null,
      accessToken: token.access_token,
      refreshToken:
        typeof token.refresh_token === 'string' ? token.refresh_token : null,
      expiresAt: new Date(Date.now() + token.expires_in * 1000),
      permissions:
        typeof token.scope === 'string'
          ? token.scope.split(/\s+/).filter(Boolean)
          : [],
    };
  }
  /** Validate and upload an image before creating the public post. */
  private async uploadImage(
    image: NonNullable<LinkedInPublication['image']>,
    author: string,
    accessToken: string,
  ): Promise<string> {
    validateUploadImage(image);
    const response = await this.request(
      'https://api.linkedin.com/rest/images?action=initializeUpload',
      {
        method: 'POST',
        headers: this.headers(accessToken),
        body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
      },
    );
    let payload: { value?: { uploadUrl?: unknown; image?: unknown } };
    try {
      payload = await response.json();
    } catch {
      throw new LinkedInFailure('REJECTED', false);
    }
    if (
      typeof payload.value?.uploadUrl !== 'string' ||
      typeof payload.value.image !== 'string' ||
      !/^urn:li:image:[A-Za-z0-9_-]+$/.test(payload.value.image)
    )
      throw new LinkedInFailure('REJECTED', false);
    const uploadUrl = parseUploadUrl(payload.value.uploadUrl);
    await this.request(uploadUrl.toString(), {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': image.mimeType,
      },
      body: new Blob([new Uint8Array(image.bytes)]),
    });
    return payload.value.image;
  }

  /** Publish text or an uploaded image and return the post identifier and link. */
  async publish(
    input: LinkedInPublication,
  ): Promise<{ providerPostId: string; permalink: string }> {
    validatePublication(input);
    const author = `urn:li:person:${input.accountId}`;
    let imageId: string | undefined;
    if (input.image)
      imageId = await this.uploadImage(input.image, author, input.accessToken);
    const post = {
      author,
      commentary: input.text,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      ...(imageId ? { content: { media: { id: imageId } } } : {}),
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    };
    const response = await this.request(
      'https://api.linkedin.com/rest/posts',
      {
        method: 'POST',
        headers: this.headers(input.accessToken),
        body: JSON.stringify(post),
      },
      true,
    );
    const id = parsePublishedPostId(response);
    return {
      providerPostId: id,
      permalink: `https://www.linkedin.com/feed/update/${id}/`,
    };
  }
}
