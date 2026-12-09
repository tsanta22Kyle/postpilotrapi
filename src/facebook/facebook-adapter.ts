import type {
  ProviderIdentity,
  SocialProvider,
} from '../social-accounts/social-provider.js';

export type FacebookFailureCode =
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'REJECTED'
  | 'UNAVAILABLE'
  | 'UNKNOWN_OUTCOME'
  | 'PAGE_SELECTION_REQUIRED';
/** Classify Facebook failures without exposing provider response details. */
export class FacebookFailure extends Error {
  constructor(
    readonly code: FacebookFailureCode,
    readonly retryable: boolean,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Facebook ${code}`);
  }
}
export interface FacebookConfig {
  appId: string;
  appSecret: string;
  apiVersion: string;
}
export interface FacebookPublication {
  pageId: string;
  accessToken: string;
  text: string;
  image?: { bytes: Uint8Array; mimeType: string };
}
const REQUIRED_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
];
const CONTENT_TASKS = [
  'CREATE_CONTENT',
  'MANAGE',
  'PROFILE_PLUS_CREATE_CONTENT',
  'PROFILE_PLUS_MANAGE',
  'PROFILE_PLUS_FULL_CONTROL',
];

type FacebookPageDetails = {
  id?: unknown;
  name?: unknown;
  access_token?: unknown;
  tasks?: unknown;
};

/** Check whether Meta granted a task that can publish Page content. */
function hasContentManagementTask(tasks: unknown[]): boolean {
  return tasks.some(
    (task) => typeof task === 'string' && CONTENT_TASKS.includes(task),
  );
}

/** Interpret a numeric retry delay when Meta provides one. */
function retryDelay(response: Response): number | undefined {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** Read a response body while keeping uncertain publication outcomes distinct. */
async function parseResponse(
  response: Response,
  publishing: boolean,
): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await response.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    if (publishing && response.ok)
      throw new FacebookFailure('UNKNOWN_OUTCOME', false);
    if (response.status >= 500)
      throw new FacebookFailure(
        publishing ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !publishing,
      );
    throw new FacebookFailure('REJECTED', false);
  }
}

/** Require a Page token and content-management permission for the chosen Page. */
function assertSelectedPage(
  page: FacebookPageDetails,
  pageId: string,
): asserts page is FacebookPageDetails & {
  id: string;
  name: string;
  access_token: string;
} {
  if (
    !page ||
    typeof page.id !== 'string' ||
    page.id !== pageId ||
    typeof page.name !== 'string' ||
    !page.name ||
    typeof page.access_token !== 'string' ||
    !page.access_token ||
    !Array.isArray(page.tasks) ||
    !hasContentManagementTask(page.tasks)
  )
    throw new FacebookFailure('UNAUTHORIZED', false);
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
    throw new FacebookFailure('REJECTED', false);
  return next;
}

/** Publication idempotency and provider-outcome reconciliation belong to the caller. */
export class FacebookAdapter implements SocialProvider {
  constructor(
    private readonly config: FacebookConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    if (
      !/^\d+$/.test(config.appId) ||
      !config.appSecret ||
      !/^v\d{1,2}\.\d{1,2}$/.test(config.apiVersion)
    )
      throw new Error('Invalid Facebook configuration');
  }
  private graph(path: string): string {
    return `https://graph.facebook.com/${this.config.apiVersion}/${path}`;
  }
  /** Build the authorization URL for Facebook Page permissions. */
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
      scope: REQUIRED_SCOPES.join(','),
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }
  /** Send a Graph API request and classify failures, including uncertain publication outcomes. */
  private async request(
    url: string,
    options: RequestInit,
    publishing = false,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new FacebookFailure(
        publishing ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !publishing,
      );
    }
    if (response.status === 401 || response.status === 403)
      throw new FacebookFailure('UNAUTHORIZED', false);
    if (response.status === 429)
      throw new FacebookFailure('RATE_LIMITED', true, retryDelay(response));
    const data = await parseResponse(response, publishing);
    if (!response.ok || data.error)
      this.rejectResponse(response, data, publishing);
    return data;
  }

  /** Translate Meta errors while preserving uncertain publication outcomes. */
  private rejectResponse(
    response: Response,
    data: Record<string, unknown>,
    publishing: boolean,
  ): never {
    const metaError =
      data.error && typeof data.error === 'object'
        ? (data.error as { code?: unknown })
        : undefined;
    const code = metaError?.code;
    const retryAfter = retryDelay(response);
    if (
      response.status === 401 ||
      response.status === 403 ||
      [190, 10, 200].includes(code as number)
    )
      throw new FacebookFailure('UNAUTHORIZED', false);
    if (response.status === 429 || [4, 17, 32, 613].includes(code as number))
      throw new FacebookFailure('RATE_LIMITED', true, retryAfter);
    if (response.status >= 500 || [1, 2].includes(code as number))
      throw new FacebookFailure(
        publishing ? 'UNKNOWN_OUTCOME' : 'UNAVAILABLE',
        !publishing,
      );
    throw new FacebookFailure('REJECTED', false);
  }
  /** Require explicit Page selection before establishing a Facebook identity. */
  // Preserve asynchronous rejection for provider input errors. skipcq: JS-0116
  async exchange(_input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<ProviderIdentity> {
    throw new FacebookFailure('PAGE_SELECTION_REQUIRED', false);
  }
  /** Exchange authorization data and retain the credentials needed to select a Page. */
  async beginPageSelection(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<{ pendingToken: string; permissions: string[] }> {
    const body = new URLSearchParams({
      client_id: this.config.appId,
      client_secret: this.config.appSecret,
      redirect_uri: input.callbackUrl,
      code: input.code,
      code_verifier: input.codeVerifier,
    });
    const result = await this.request(this.graph('oauth/access_token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (typeof result.access_token !== 'string' || !result.access_token)
      throw new FacebookFailure('REJECTED', false);
    const granted = await this.grantedPermissions(result.access_token);
    return { pendingToken: result.access_token, permissions: granted };
  }
  /** Confirm the permissions currently granted to the user token. */
  private async grantedPermissions(token: string): Promise<string[]> {
    const perms = await this.request(this.graph('me/permissions'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!Array.isArray(perms.data))
      throw new FacebookFailure('REJECTED', false);
    const granted = perms.data
      .filter(
        (item: unknown) =>
          item &&
          typeof item === 'object' &&
          (item as { status?: unknown }).status === 'granted' &&
          typeof (item as { permission?: unknown }).permission === 'string',
      )
      .map((item: { permission: string }) => item.permission);
    if (!REQUIRED_SCOPES.every((scope) => granted.includes(scope)))
      throw new FacebookFailure('UNAUTHORIZED', false);
    return granted;
  }
  /** Select a Page only when the user can create or manage content. */
  private eligiblePage(
    page: { id?: unknown; name?: unknown; tasks?: unknown },
    seen: Set<string>,
  ): { id: string; name: string } | undefined {
    if (
      !page ||
      typeof page !== 'object' ||
      typeof page.id !== 'string' ||
      !/^\d+$/.test(page.id) ||
      typeof page.name !== 'string' ||
      !page.name ||
      !Array.isArray(page.tasks)
    )
      throw new FacebookFailure('REJECTED', false);
    if (hasContentManagementTask(page.tasks) && !seen.has(page.id)) {
      return { id: page.id, name: page.name };
    }
    return undefined;
  }

  /** List manageable Pages while validating pagination and avoiding duplicates. */
  async listPages(
    pendingToken: string,
  ): Promise<Array<{ id: string; name: string }>> {
    if (!pendingToken) throw new FacebookFailure('INVALID_INPUT', false);
    const result: Array<{ id: string; name: string }> = [];
    const seen = new Set<string>();
    let after: string | undefined;
    for (let index = 0; index < 10; index++) {
      const params = new URLSearchParams({
        fields: 'id,name,tasks',
        limit: '100',
      });
      if (after) params.set('after', after);
      const pages = await this.request(this.graph(`me/accounts?${params}`), {
        headers: { Authorization: `Bearer ${pendingToken}` },
      });
      if (!Array.isArray(pages.data))
        throw new FacebookFailure('REJECTED', false);
      for (const page of pages.data as Array<{
        id?: unknown;
        name?: unknown;
        tasks?: unknown;
      }>) {
        const eligible = this.eligiblePage(page, seen);
        if (eligible) {
          seen.add(eligible.id);
          result.push(eligible);
        }
      }
      const next = nextPageCursor(pages.paging, after);
      if (!next) return result;
      after = next;
    }
    throw new FacebookFailure('REJECTED', false);
  }
  /** Verify the selected Page and obtain its publishing identity. */
  async selectPage(
    pendingToken: string,
    pageId: string,
    granted: string[],
  ): Promise<ProviderIdentity> {
    if (
      !pendingToken ||
      !/^\d+$/.test(pageId) ||
      !Array.isArray(granted) ||
      !REQUIRED_SCOPES.every((scope) => granted.includes(scope))
    )
      throw new FacebookFailure('INVALID_INPUT', false);
    const currentPermissions = await this.grantedPermissions(pendingToken);
    const page = (await this.request(
      this.graph(`${pageId}?fields=id%2Cname%2Caccess_token%2Ctasks`),
      { headers: { Authorization: `Bearer ${pendingToken}` } },
    )) as FacebookPageDetails;
    assertSelectedPage(page, pageId);
    return {
      providerAccountId: page.id,
      displayName: page.name,
      accessToken: page.access_token,
      permissions: currentPermissions,
    };
  }
  /** Prepare the correct Graph API request for text or photo publication. */
  private buildPublicationRequest(input: FacebookPublication): {
    body: URLSearchParams | FormData;
    endpoint: string;
  } {
    let body: URLSearchParams | FormData;
    let endpoint: string;
    if (input.image) {
      if (
        ![
          'image/jpeg',
          'image/png',
          'image/gif',
          'image/bmp',
          'image/tiff',
        ].includes(input.image.mimeType) ||
        !input.image.bytes.length ||
        input.image.bytes.length > 10_000_000
      )
        throw new FacebookFailure('INVALID_INPUT', false);
      body = new FormData();
      body.set(
        'source',
        new Blob([new Uint8Array(input.image.bytes)], {
          type: input.image.mimeType,
        }),
        'asset',
      );
      body.set('caption', input.text);
      body.set('published', 'true');
      endpoint = this.graph(`${input.pageId}/photos`);
    } else {
      body = new URLSearchParams({ message: input.text });
      endpoint = this.graph(`${input.pageId}/feed`);
    }
    return { body, endpoint };
  }

  /** Check the provider result and build a link for the published content. */
  private publicationResult(
    result: Record<string, unknown>,
    input: FacebookPublication,
  ): { providerPostId: string; permalink: string } {
    const id = typeof result.post_id === 'string' ? result.post_id : result.id;
    if (typeof id !== 'string' || !/^(?:\d+_\d+|\d+)$/.test(id))
      throw new FacebookFailure('UNKNOWN_OUTCOME', false);
    if (id.includes('_')) {
      const [page, post] = id.split('_');
      if (page !== input.pageId)
        throw new FacebookFailure('UNKNOWN_OUTCOME', false);
      return {
        providerPostId: id,
        permalink: `https://www.facebook.com/${page}/posts/${post}`,
      };
    }
    if (!input.image) throw new FacebookFailure('UNKNOWN_OUTCOME', false);
    return {
      providerPostId: id,
      permalink: `https://www.facebook.com/photo/?fbid=${id}`,
    };
  }

  /** Publish text or a photo and return the provider identifier and link. */
  async publish(
    input: FacebookPublication,
  ): Promise<{ providerPostId: string; permalink: string }> {
    if (
      !/^\d+$/.test(input.pageId) ||
      !input.accessToken ||
      typeof input.text !== 'string' ||
      input.text.length > 63206 ||
      (!input.text.trim() && !input.image)
    )
      throw new FacebookFailure('INVALID_INPUT', false);
    const { body, endpoint } = this.buildPublicationRequest(input);
    const result = await this.request(
      endpoint,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${input.accessToken}` },
        body,
      },
      true,
    );
    return this.publicationResult(result, input);
  }
}
