import type {
  ProviderIdentity,
  SocialProvider,
} from '../social-accounts/social-provider.js';

export type InstagramFailureCode =
  | 'INVALID_INPUT'
  | 'ACCOUNT_SELECTION_REQUIRED'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'REJECTED'
  | 'UNAVAILABLE'
  | 'UNKNOWN_OUTCOME'
  | 'NOT_READY'
  | 'ALREADY_PUBLISHED';
/** Classify Instagram failures without exposing provider response details. */
export class InstagramFailure extends Error {
  constructor(
    readonly code: InstagramFailureCode,
    readonly retryable = false,
  ) {
    super(`Instagram ${code}`);
  }
}
export interface InstagramConfig {
  appId: string;
  appSecret: string;
  apiVersion: string;
  imageHosts: string[];
}
type Credentials = { accountId: string; accessToken: string };
type Container = Credentials & { containerId: string };
const scopes = [
  'pages_show_list',
  'pages_read_engagement',
  'instagram_basic',
  'instagram_content_publish',
];
const validId = (id: string) => /^\d{1,64}$/.test(id);

type InstagramPage = {
  id: string;
  name: string;
  tasks: unknown[];
  instagram_business_account?: { id?: unknown };
};

/** Validate the basic Page fields before checking its Instagram eligibility. */
function parseInstagramPage(entry: unknown): InstagramPage {
  if (!entry || typeof entry !== 'object')
    throw new InstagramFailure('REJECTED');
  const page = entry as Partial<InstagramPage>;
  if (
    typeof page.id !== 'string' ||
    !validId(page.id) ||
    typeof page.name !== 'string' ||
    !page.name ||
    page.name.length > 200 ||
    !Array.isArray(page.tasks)
  )
    throw new InstagramFailure('REJECTED');
  return page as InstagramPage;
}

/** Require an attached Instagram account and a Page content-management task. */
function canPublishToInstagram(page: InstagramPage): boolean {
  const account = page.instagram_business_account;
  return Boolean(
    account &&
    typeof account.id === 'string' &&
    validId(account.id) &&
    page.tasks.some(
      (task: unknown) => task === 'MANAGE' || task === 'CREATE_CONTENT',
    ),
  );
}

/** Return the next Page cursor and reject malformed or repeating pagination. */
function nextPageCursor(
  paging: unknown,
  previous?: string,
): string | undefined {
  const page = paging as
    { next?: unknown; cursors?: { after?: unknown } } | undefined;
  if (!page?.next) return undefined;
  const next = page.cursors?.after;
  if (
    typeof next !== 'string' ||
    !next ||
    next.length > 2048 ||
    next === previous
  )
    throw new InstagramFailure('REJECTED');
  return next;
}

/** Confirm the selected Page still grants content access to its Instagram account. */
function selectedInstagramId(
  page: Record<string, unknown>,
  pageId: string,
): string {
  const account = page.instagram_business_account as
    { id?: unknown } | undefined;
  if (
    page.id !== pageId ||
    !Array.isArray(page.tasks) ||
    !page.tasks.some(
      (task: unknown) => task === 'MANAGE' || task === 'CREATE_CONTENT',
    ) ||
    !account ||
    typeof account.id !== 'string' ||
    !validId(account.id)
  )
    throw new InstagramFailure('UNAUTHORIZED');
  return account.id;
}

/** Validate Meta credentials, API version and image host allowlist. */
function validateInstagramConfig(config: InstagramConfig): void {
  if (
    !validId(config.appId) ||
    !config.appSecret ||
    !/^v\d{1,2}\.\d{1,2}$/.test(config.apiVersion) ||
    !config.imageHosts.length ||
    config.imageHosts.some((host) => !/^[a-z0-9.-]+$/.test(host))
  )
    throw new Error('Invalid Instagram configuration');
}

/** Reject containers that are not ready or have already been published. */
function assertContainerReady(status: string): void {
  if (status === 'IN_PROGRESS') throw new InstagramFailure('NOT_READY', true);
  if (status === 'PUBLISHED') throw new InstagramFailure('ALREADY_PUBLISHED');
  if (status !== 'FINISHED') throw new InstagramFailure('REJECTED');
}

/** Decode an object response while preserving uncertain mutation outcomes. */
async function parseResponseBody(
  response: Response,
  mutating: boolean,
): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json();
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new InstagramFailure(
      mutating ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
      !mutating,
    );
  }
}

/** Isolated adapter: callers must persist container IDs before attempting publication. */
export class InstagramAdapter implements SocialProvider {
  constructor(
    private readonly config: InstagramConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    validateInstagramConfig(config);
  }
  private graph(path: string): string {
    return `https://graph.facebook.com/${this.config.apiVersion}/${path}`;
  }
  /** Build the authorization URL for Instagram account access. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    callbackUrl: string;
  }): Promise<string> {
    const url = new URL(
      `https://www.facebook.com/${this.config.apiVersion}/dialog/oauth`,
    );
    url.search = new URLSearchParams({
      client_id: this.config.appId,
      redirect_uri: input.callbackUrl,
      response_type: 'code',
      state: input.state,
      scope: scopes.join(','),
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }
  /** Reject implicit account selection because a Page must be chosen. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async exchange(): Promise<ProviderIdentity> {
    throw new InstagramFailure('ACCOUNT_SELECTION_REQUIRED');
  }
  /** Blocked until outbound telemetry cannot capture the client secret in Meta's documented GET URL. */
  // Preserve promise rejections for synchronous validation or storage errors. skipcq: JS-0116
  async beginPageSelection(_input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<{ pendingToken: string; permissions: string[] }> {
    throw new InstagramFailure('UNAVAILABLE');
  }
  /** Check that the user token still grants the required permissions. */
  private async grantedPermissions(token: string): Promise<string[]> {
    const result = await this.request('me/permissions', token);
    if (!Array.isArray(result.data)) throw new InstagramFailure('REJECTED');
    const permissions: string[] = result.data
      .filter(
        (entry: unknown) =>
          entry &&
          typeof entry === 'object' &&
          (entry as { status?: unknown }).status === 'granted' &&
          typeof (entry as { permission?: unknown }).permission === 'string',
      )
      .map((entry: { permission: string }) => entry.permission);
    if (!scopes.every((scope) => permissions.includes(scope)))
      throw new InstagramFailure('UNAUTHORIZED');
    return permissions;
  }
  /** Check whether a managed Facebook Page can represent an Instagram account. */
  private instagramPage(
    entry: unknown,
    seen: Set<string>,
  ): { id: string; name: string } | undefined {
    const item = parseInstagramPage(entry);
    if (canPublishToInstagram(item) && !seen.has(item.id)) {
      return { id: item.id, name: item.name };
    }
    return undefined;
  }

  /** List eligible Pages linked to Instagram professional accounts. */
  async listPages(token: string): Promise<Array<{ id: string; name: string }>> {
    const result: Array<{ id: string; name: string }> = [];
    const seen = new Set<string>();
    let after: string | undefined;
    for (let index = 0; index < 10; index++) {
      const params = new URLSearchParams({
        fields: 'id,name,tasks,instagram_business_account',
        limit: '100',
      });
      if (after) params.set('after', after);
      const page = await this.request(`me/accounts?${params}`, token);
      if (!Array.isArray(page.data)) throw new InstagramFailure('REJECTED');
      for (const entry of page.data) {
        const page = this.instagramPage(entry, seen);
        if (page) {
          seen.add(page.id);
          result.push(page);
        }
      }
      const cursor = nextPageCursor(page.paging, after);
      if (!cursor) return result;
      after = cursor;
    }
    throw new InstagramFailure('REJECTED');
  }
  /** Verify the selected Page and return its linked Instagram identity. */
  async selectPage(
    token: string,
    pageId: string,
    permissions: string[],
  ): Promise<ProviderIdentity> {
    if (
      !validId(pageId) ||
      !Array.isArray(permissions) ||
      !scopes.every((scope) => permissions.includes(scope))
    )
      throw new InstagramFailure('INVALID_INPUT');
    const current = await this.grantedPermissions(token);
    // Re-enumerate with the original user token: a direct page lookup alone does not establish membership.
    const pages = await this.listPages(token);
    const selected = pages.find((page) => page.id === pageId);
    if (!selected) throw new InstagramFailure('UNAUTHORIZED');
    const page = await this.request(
      `${pageId}?fields=id,name,tasks,instagram_business_account`,
      token,
    );
    const accountId = selectedInstagramId(page, pageId);
    return {
      providerAccountId: accountId,
      displayName: selected.name,
      accessToken: token,
      permissions: current,
    };
  }
  /** Classify HTTP failures while preserving uncertain mutation outcomes. */
  private validateResponse(response: Response, mutating: boolean): void {
    if (response.status === 401 || response.status === 403)
      throw new InstagramFailure('UNAUTHORIZED');
    if (response.status === 429)
      throw new InstagramFailure('RATE_LIMITED', true);
    if (response.status >= 500)
      throw new InstagramFailure(
        mutating ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !mutating,
      );
    if (!response.ok) throw new InstagramFailure('REJECTED');
  }

  /** Send a Graph request while preserving uncertain mutation outcomes. */
  private async request(
    path: string,
    token: string,
    body?: URLSearchParams,
    mutating = false,
  ): Promise<Record<string, unknown>> {
    if (!token || /[\r\n]/.test(token))
      throw new InstagramFailure('INVALID_INPUT');
    let response: Response;
    try {
      response = await this.fetcher(this.graph(path), {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body
            ? { 'Content-Type': 'application/x-www-form-urlencoded' }
            : {}),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new InstagramFailure(
        mutating ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !mutating,
      );
    }
    this.validateResponse(response, mutating);
    return parseResponseBody(response, mutating);
  }
  /** Require a permitted HTTPS host before Instagram fetches an image. */
  private validateImageUrl(imageUrl: string): void {
    let url: URL;
    try {
      url = new URL(imageUrl);
    } catch {
      throw new InstagramFailure('INVALID_INPUT');
    }
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      !this.config.imageHosts.includes(url.hostname)
    )
      throw new InstagramFailure('INVALID_INPUT');
  }

  /** Create an image container using an approved HTTPS image URL. */
  async createContainer(
    input: Credentials & { imageUrl: string; caption: string },
  ): Promise<string> {
    if (
      !validId(input.accountId) ||
      input.imageUrl.length > 8192 ||
      input.caption.length > 2200
    )
      throw new InstagramFailure('INVALID_INPUT');
    this.validateImageUrl(input.imageUrl);
    const result = await this.request(
      `${input.accountId}/media`,
      input.accessToken,
      new URLSearchParams({
        image_url: input.imageUrl,
        caption: input.caption,
      }),
      true,
    );
    if (typeof result.id !== 'string' || !validId(result.id))
      throw new InstagramFailure('UNKNOWN_OUTCOME');
    return result.id;
  }
  /** Read the processing status of an Instagram media container. */
  async getContainerStatus(input: Container): Promise<string> {
    if (!validId(input.accountId) || !validId(input.containerId))
      throw new InstagramFailure('INVALID_INPUT');
    const result = await this.request(
      `${input.containerId}?fields=status_code`,
      input.accessToken,
    );
    if (
      typeof result.status_code !== 'string' ||
      !['IN_PROGRESS', 'FINISHED', 'ERROR', 'EXPIRED', 'PUBLISHED'].includes(
        result.status_code,
      )
    )
      throw new InstagramFailure('UNAVAILABLE', true);
    return result.status_code;
  }
  /** Publish a finished container and avoid resending an already published one. */
  async publishContainer(input: Container): Promise<string> {
    const status = await this.getContainerStatus(input);
    assertContainerReady(status);
    const result = await this.request(
      `${input.accountId}/media_publish`,
      input.accessToken,
      new URLSearchParams({ creation_id: input.containerId }),
      true,
    );
    if (typeof result.id !== 'string' || !validId(result.id))
      throw new InstagramFailure('UNKNOWN_OUTCOME');
    return result.id;
  }
}
