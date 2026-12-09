import type {
  ProviderIdentity,
  SocialProvider,
} from '../social-accounts/social-provider.js';

export type PinterestFailureCode =
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'REJECTED'
  | 'UNAVAILABLE'
  | 'UNKNOWN_OUTCOME';
/** Classify Pinterest failures without exposing provider response details. */
export class PinterestFailure extends Error {
  constructor(
    readonly code: PinterestFailureCode,
    readonly retryable: boolean,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Pinterest ${code}`);
  }
}
export interface PinterestConfig {
  clientId: string;
  clientSecret: string;
}
export interface PinterestPublication {
  accessToken: string;
  boardId: string;
  imageUrl: string;
  description: string;
  title?: string;
  link?: string;
}
export interface PinterestBoard {
  id: string;
  name: string;
  privacy?: string;
}
const SCOPES = [
  'user_accounts:read',
  'boards:read',
  'boards:write',
  'pins:read',
  'pins:write',
];
const ID = /^\d{1,32}$/;
const API = 'https://api.pinterest.com/v5';

/** Accept only the numeric identifiers returned by Pinterest. */
function isPinterestId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

/** Check provider text that must be present but may contain whitespace. */
function isBoundedText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= maxLength
  );
}

/** Detect user credentials that must not appear in provider URLs. */
function hasUrlCredentials(url: URL): boolean {
  return Boolean(url.username || url.password);
}

/** Reject non-HTTPS URLs, embedded credentials and fragments. */
function validHttps(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !hasUrlCredentials(url) &&
      !url.hash &&
      Boolean(url.hostname)
    );
  } catch {
    return false;
  }
}

/** Validate the identifier accepted by Pinterest's OAuth endpoints. */
function isValidClientId(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,255}$/.test(value);
}

/** Reject missing or excessively long OAuth client secrets. */
function isValidClientSecret(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096;
}

/** Ensure OAuth state is present and within the accepted size limit. */
function isValidOAuthState(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024;
}
function accessHeader(token: string): Record<string, string> {
  if (
    typeof token !== 'string' ||
    !token ||
    token.length > 8192 ||
    /\s/.test(token)
  )
    throw new PinterestFailure('INVALID_INPUT', false);
  return { Authorization: `Bearer ${token}` };
}

/** Accept only positive token lifetimes within the provider limit. */
function validTokenLifetime(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 315_576_000
  );
}

/** Verify the access token, lifetime and scopes returned by Pinterest. */
function assertTokenResponse(
  result: Record<string, unknown>,
): asserts result is Record<string, unknown> & {
  access_token: string;
  expires_in: number;
  scope: string;
} {
  if (
    typeof result.access_token !== 'string' ||
    !result.access_token ||
    !validTokenLifetime(result.expires_in) ||
    typeof result.scope !== 'string' ||
    (result.refresh_token !== undefined &&
      typeof result.refresh_token !== 'string')
  )
    throw new PinterestFailure('UNKNOWN_OUTCOME', false);
}

/** Validate a board received from Pinterest before exposing it to callers. */
function parseBoard(entry: unknown): PinterestBoard {
  if (!entry || typeof entry !== 'object')
    throw new PinterestFailure('UNAVAILABLE', false);
  const board = entry as Record<string, unknown>;
  if (
    !isPinterestId(board.id) ||
    !isBoundedText(board.name, 1024) ||
    (board.privacy !== undefined && typeof board.privacy !== 'string')
  )
    throw new PinterestFailure('UNAVAILABLE', false);
  return {
    id: board.id,
    name: board.name,
    ...(typeof board.privacy === 'string' ? { privacy: board.privacy } : {}),
  };
}

/** Validate pagination options before requesting boards from Pinterest. */
function validateBoardOptions(options: {
  pageSize?: number;
  bookmark?: string;
}): void {
  if (
    !options ||
    (options.pageSize !== undefined &&
      (!Number.isInteger(options.pageSize) ||
        options.pageSize < 1 ||
        options.pageSize > 250)) ||
    (options.bookmark !== undefined && !isBoundedText(options.bookmark, 4096))
  )
    throw new PinterestFailure('INVALID_INPUT', false);
}

/** Parse a bounded retry delay without treating malformed headers as a delay. */
function parseRetryAfter(response: Response): number | undefined {
  const value = response.headers.get('retry-after');
  const seconds = value && /^\d+$/.test(value) ? Number(value) : undefined;
  return seconds !== undefined &&
    Number.isSafeInteger(seconds) &&
    seconds > 0 &&
    seconds <= 86400
    ? seconds
    : undefined;
}

/** Validate one Pinterest board page before returning its boards and cursor. */
function parseBoardPage(result: Record<string, unknown>): {
  items: PinterestBoard[];
  bookmark: string | null;
} {
  if (
    !Array.isArray(result.items) ||
    result.items.length > 250 ||
    (result.bookmark !== null &&
      result.bookmark !== undefined &&
      (typeof result.bookmark !== 'string' || result.bookmark.length > 4096))
  )
    throw new PinterestFailure('UNAVAILABLE', false);
  return {
    items: result.items.map(parseBoard),
    bookmark: (result.bookmark as string | null | undefined) ?? null,
  };
}

/** Prefer a bounded business name when Pinterest provides one. */
function accountDisplayName(businessName: unknown, username: string): string {
  if (
    typeof businessName === 'string' &&
    businessName.trim() &&
    businessName.length <= 255
  )
    return businessName;
  return username;
}

/** Keep an optional profile image only when it is a safe HTTPS URL. */
function accountAvatar(value: unknown): string | undefined {
  return typeof value === 'string' && validHttps(value) ? value : undefined;
}

/** Validate and map the provider account returned after authorization. */
function parseAccount(account: Record<string, unknown>): {
  providerAccountId: string;
  displayName: string;
  accountHandle: string;
  avatarUrl?: string;
} {
  if (!isPinterestId(account.id) || !isBoundedText(account.username, 255))
    throw new PinterestFailure('UNAVAILABLE', false);
  const displayName = accountDisplayName(
    account.business_name,
    account.username,
  );
  const avatarUrl = accountAvatar(account.profile_image);
  return {
    providerAccountId: account.id,
    displayName,
    accountHandle: account.username,
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}

/** The caller owns durable attempt state and must not replay unknown outcomes. */
export class PinterestAdapter implements SocialProvider {
  constructor(
    private readonly config: PinterestConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (
      !config ||
      !isValidClientId(config.clientId) ||
      !isValidClientSecret(config.clientSecret)
    )
      throw new Error('Invalid Pinterest configuration');
  }
  /** Build the Pinterest authorization URL after validating state and callback. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    callbackUrl: string;
  }): Promise<string> {
    if (
      !input ||
      !isValidOAuthState(input.state) ||
      !validHttps(input.callbackUrl)
    )
      throw new PinterestFailure('INVALID_INPUT', false);
    const url = new URL('https://www.pinterest.com/oauth/');
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: input.callbackUrl,
      response_type: 'code',
      scope: SCOPES.join(','),
      state: input.state,
    }).toString();
    return url.toString();
  }
  /** Classify an unsuccessful response without retrying uncertain effects. */
  private rejectResponse(response: Response, effect: boolean): never {
    const retryAfter = parseRetryAfter(response);
    if (response.status === 401 || response.status === 403)
      throw new PinterestFailure('UNAUTHORIZED', false);
    if (response.status === 429)
      throw new PinterestFailure('RATE_LIMITED', true, retryAfter);
    if (response.status >= 500)
      throw new PinterestFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    throw new PinterestFailure('REJECTED', false);
  }

  /** Send a Pinterest request and retain unknown outcomes for operations with effects. */
  private async request(
    url: string,
    options: RequestInit,
    effect = false,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new PinterestFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    }
    if (!response.ok) this.rejectResponse(response, effect);
    try {
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || Array.isArray(body))
        throw new Error();
      return body as Record<string, unknown>;
    } catch {
      throw new PinterestFailure(
        effect ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !effect,
      );
    }
  }
  /** Exchange or refresh credentials and validate the returned token. */
  private async token(body: URLSearchParams): Promise<{
    accessToken: string;
    refreshToken?: string;
    expiresAt: Date;
    permissions: string[];
  }> {
    const authorization = Buffer.from(
      `${this.config.clientId}:${this.config.clientSecret}`,
      'utf8',
    ).toString('base64');
    const result = await this.request(
      `${API}/oauth/token`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authorization}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      },
      true,
    );
    assertTokenResponse(result);
    const permissions = result.scope.split(/[\s,]+/).filter(Boolean);
    return {
      accessToken: result.access_token,
      ...(result.refresh_token
        ? { refreshToken: result.refresh_token as string }
        : {}),
      expiresAt: new Date(Date.now() + result.expires_in * 1000),
      permissions,
    };
  }
  /** Exchange the authorization code and retrieve the Pinterest account. */
  async exchange(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<ProviderIdentity> {
    if (
      !input ||
      typeof input.code !== 'string' ||
      !input.code ||
      input.code.length > 4096 ||
      !validHttps(input.callbackUrl)
    )
      throw new PinterestFailure('INVALID_INPUT', false);
    const token = await this.token(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: input.callbackUrl,
      }),
    );
    const account = await this.request(`${API}/user_account`, {
      method: 'GET',
      headers: accessHeader(token.accessToken),
    });
    return {
      ...parseAccount(account),
      ...token,
    };
  }
  /** Refresh a Pinterest access token using a validated refresh token. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async refresh(refreshToken: string) {
    if (
      typeof refreshToken !== 'string' ||
      !refreshToken ||
      refreshToken.length > 8192 ||
      /\s/.test(refreshToken)
    )
      throw new PinterestFailure('INVALID_INPUT', false);
    return this.token(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    );
  }
  /** List boards available to the connected account using bounded pagination. */
  async listBoards(
    accessToken: string,
    options: { pageSize?: number; bookmark?: string },
  ): Promise<{ items: PinterestBoard[]; bookmark: string | null }> {
    validateBoardOptions(options);
    const url = new URL(`${API}/boards`);
    url.searchParams.set('page_size', String(options.pageSize ?? 25));
    if (options.bookmark) url.searchParams.set('bookmark', options.bookmark);
    const result = await this.request(url.toString(), {
      method: 'GET',
      headers: accessHeader(accessToken),
    });
    return parseBoardPage(result);
  }
  /** Validate optional public text and destination link. */
  private hasInvalidOptionalPublicationFields(
    input: PinterestPublication,
  ): boolean {
    return (
      (input.title !== undefined &&
        (typeof input.title !== 'string' || input.title.length > 100)) ||
      (input.link !== undefined &&
        (typeof input.link !== 'string' ||
          input.link.length > 8192 ||
          !validHttps(input.link)))
    );
  }

  /** Check the selected board, image and optional link before publication. */
  private validatePublication(input: PinterestPublication): void {
    if (
      !input ||
      !isPinterestId(input.boardId) ||
      typeof input.imageUrl !== 'string' ||
      input.imageUrl.length > 8192 ||
      !validHttps(input.imageUrl) ||
      typeof input.description !== 'string' ||
      input.description.length > 500 ||
      this.hasInvalidOptionalPublicationFields(input)
    )
      throw new PinterestFailure('INVALID_INPUT', false);
  }

  /** Publish an image to the selected board and return the resulting Pin. */
  async publish(
    input: PinterestPublication,
  ): Promise<{ providerPostId: string; permalink: string }> {
    this.validatePublication(input);
    const headers = accessHeader(input.accessToken);
    const board = await this.request(
      `${API}/boards/${encodeURIComponent(input.boardId)}`,
      { method: 'GET', headers },
    );
    if (board.id !== input.boardId || board.is_ads_only === true)
      throw new PinterestFailure('REJECTED', false);
    const result = await this.request(
      `${API}/pins`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          board_id: input.boardId,
          description: input.description,
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.link === undefined ? {} : { link: input.link }),
          media_source: {
            source_type: 'image_url',
            url: input.imageUrl,
            is_standard: true,
          },
        }),
      },
      true,
    );
    if (
      typeof result.id !== 'string' ||
      !ID.test(result.id) ||
      result.board_id !== input.boardId
    )
      throw new PinterestFailure('UNKNOWN_OUTCOME', false);
    return {
      providerPostId: result.id,
      permalink: `https://www.pinterest.com/pin/${result.id}/`,
    };
  }
}
