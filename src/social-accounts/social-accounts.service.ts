import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SocialAccountsRepository } from './social-accounts.repository.js';
import { BrandsService } from '../brands/brands.service.js';
import { isUuid } from '../brands/brand-input.js';
import {
  challenge,
  decryptSecret,
  digestState,
  encryptSecret,
  newState,
  newVerifier,
  parseKey,
  validateRedirect,
} from './oauth-crypto.js';
import {
  SOCIAL_PLATFORMS,
  SocialProviderRegistry,
  supportsPageSelection,
  type ProviderIdentity,
  type SocialPlatform,
} from './social-provider.js';

type StartInput = {
  brandId: string;
  platform: SocialPlatform;
  redirectUri?: string;
};
type CallbackInput = { state: unknown; code?: unknown; error?: unknown };
const statePattern = /^[A-Za-z0-9_-]{43}$/;

/** Accept non-empty provider values only within their storage limits. */
function isBoundedProviderText(
  value: unknown,
  maxLength: number,
): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= maxLength
  );
}

/** Check token values and expiry before storing a provider identity. */
function hasValidProviderTokens(value: ProviderIdentity): boolean {
  return (
    isBoundedProviderText(value.accessToken, 16384) &&
    (value.refreshToken == null ||
      isBoundedProviderText(value.refreshToken, 16384)) &&
    (value.expiresAt == null ||
      (value.expiresAt instanceof Date &&
        Number.isFinite(value.expiresAt.getTime())))
  );
}

/** Verify the scopes and optional account handle supplied by the provider. */
function hasValidProviderMetadata(value: ProviderIdentity): boolean {
  return (
    Array.isArray(value.permissions) &&
    value.permissions.length <= 100 &&
    value.permissions.every(
      (permission) =>
        typeof permission === 'string' &&
        permission.length > 0 &&
        permission.length <= 256,
    ) &&
    (value.accountHandle == null ||
      (typeof value.accountHandle === 'string' &&
        value.accountHandle.length <= 256))
  );
}

/** Validate provider data before it is encrypted and persisted. */
function providerIdentity(value: ProviderIdentity): ProviderIdentity {
  if (
    !value ||
    !isBoundedProviderText(value.providerAccountId, 256) ||
    !isBoundedProviderText(value.displayName, 200) ||
    !hasValidProviderTokens(value) ||
    !hasValidProviderMetadata(value)
  )
    throw new ServiceUnavailableException('Invalid provider identity');
  validateProviderAvatar(value.avatarUrl);
  return value;
}

/** Only allow provider avatars with an HTTP(S) URL and no embedded credentials. */
function validateProviderAvatar(
  avatarUrl: ProviderIdentity['avatarUrl'],
): void {
  if (avatarUrl == null) return;
  try {
    const url = new URL(avatarUrl);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error();
  } catch {
    throw new ServiceUnavailableException('Invalid provider identity');
  }
}

/** Validate a callback code or error while allowing the other to be absent. */
function validCallbackField(value: unknown, maxLength: number): boolean {
  return (
    value === undefined ||
    (typeof value === 'string' && value.length > 0 && value.length <= maxLength)
  );
}

/** Validate OAuth callback parameters before consuming the single-use state. */
function assertValidCallback(
  input: CallbackInput,
): asserts input is CallbackInput & { state: string } {
  if (
    !input ||
    typeof input.state !== 'string' ||
    !statePattern.test(input.state) ||
    (typeof input.code !== 'string' && typeof input.error !== 'string') ||
    !validCallbackField(input.code, 4096) ||
    !validCallbackField(input.error, 1000) ||
    (input.code !== undefined && input.error !== undefined)
  )
    throw new BadRequestException('Invalid OAuth callback');
}

/** Validate the requested brand, platform and optional redirect. */
function validateConnectionRequest(input: StartInput): void {
  if (
    !input ||
    typeof input !== 'object' ||
    Object.keys(input).some(
      (k) => !['brandId', 'platform', 'redirectUri'].includes(k),
    ) ||
    typeof input.brandId !== 'string' ||
    !isUuid(input.brandId) ||
    !SOCIAL_PLATFORMS.includes(input.platform) ||
    (input.redirectUri !== undefined && typeof input.redirectUri !== 'string')
  )
    throw new BadRequestException('Invalid social connection request');
}

/** Validate the short-lived credentials used to select a Facebook Page. */
function validatePageSelectionCredentials(pending: {
  pendingToken: string;
  permissions: string[];
}): void {
  if (
    !pending ||
    typeof pending.pendingToken !== 'string' ||
    !pending.pendingToken ||
    pending.pendingToken.length > 16384 ||
    !Array.isArray(pending.permissions) ||
    pending.permissions.length > 100 ||
    pending.permissions.some(
      (value) => typeof value !== 'string' || !value || value.length > 256,
    )
  )
    throw new ServiceUnavailableException('Invalid provider credentials');
}

/** Require an HTTPS callback without credentials, query or fragment. */
function validateCallbackUrl(value: string): void {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    )
      throw new Error();
  } catch {
    throw new Error('SOCIAL_OAUTH_CALLBACK_URL must be an HTTPS URL');
  }
}

/** Verify Page data before returning it to the authenticated user. */
function validateProviderPages(
  pages: Array<{ id: string; name: string }>,
): void {
  if (
    !Array.isArray(pages) ||
    pages.length > 1000 ||
    pages.some(
      (page) =>
        !page ||
        typeof page.id !== 'string' ||
        !/^\d{1,64}$/.test(page.id) ||
        typeof page.name !== 'string' ||
        !page.name ||
        page.name.length > 200,
    )
  )
    throw new ServiceUnavailableException('Invalid provider Pages');
}

/** Report connected accounts with an expired token as expired. */
function effectiveAccountStatus(account: {
  status: string;
  expiresAt: Date | null;
}): string {
  return account.status === 'CONNECTED' &&
    account.expiresAt &&
    account.expiresAt <= new Date()
    ? 'EXPIRED'
    : account.status;
}

/** Reject missing, consumed or expired Page selections. */
function assertAvailableSelection<
  T extends { usedAt: Date | null; expiresAt: Date },
>(row: T | null): asserts row is T {
  if (!row || row.usedAt || row.expiresAt <= new Date())
    throw new NotFoundException('Page selection not found');
}

/** Ensure the selected account belongs to the expected platform and is usable. */
function assertConnectedAccount<
  T extends {
    platform: string;
    status: string;
    tokenEncrypted: string | null;
    expiresAt: Date | null;
  },
>(
  account: T | null,
  platform: SocialPlatform,
): asserts account is T & { tokenEncrypted: string } {
  if (!account || account.platform !== platform)
    throw new NotFoundException('Social account not found');
  if (
    account.status !== 'CONNECTED' ||
    !account.tokenEncrypted ||
    (account.expiresAt && account.expiresAt <= new Date())
  )
    throw new ConflictException('Social account is not connected');
}

/** Coordinate authorized social connections and encrypted provider credentials. */
@Injectable()
export class SocialAccountsService implements OnModuleInit, OnModuleDestroy {
  private readonly key: Buffer;
  private readonly callbackUrl: string;
  private readonly allowedRedirects: string[];
  private readonly logger = new Logger(SocialAccountsService.name);
  private cleanupTimer?: ReturnType<typeof setInterval>;
  constructor(
    private readonly repository: SocialAccountsRepository,
    private readonly brands: BrandsService,
    config: ConfigService,
    private readonly providers: SocialProviderRegistry,
  ) {
    this.key = parseKey(
      config.getOrThrow<string>('SOCIAL_TOKEN_ENCRYPTION_KEY'),
    );
    this.callbackUrl = config.getOrThrow<string>('SOCIAL_OAUTH_CALLBACK_URL');
    validateCallbackUrl(this.callbackUrl);
    this.allowedRedirects = config
      .getOrThrow<string>('SOCIAL_OAUTH_REDIRECT_URLS')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (!this.allowedRedirects.length)
      throw new Error(
        'SOCIAL_OAUTH_REDIRECT_URLS must contain approved HTTPS URLs',
      );
    for (const url of this.allowedRedirects)
      validateRedirect(url, this.allowedRedirects);
  }
  /** Start periodic cleanup of expired OAuth state. */
  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => {
      this.purgeExpired().catch(() =>
        this.logger.warn('Expired OAuth state cleanup failed'),
      );
    }, 60_000);
    this.cleanupTimer.unref();
  }
  /** Stop the periodic OAuth cleanup timer. */
  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
  /** Remove expired OAuth state and Page selection records. */
  async purgeExpired(): Promise<void> {
    await this.repository.purgeExpired(new Date());
  }
  /** Start a brand-authorized OAuth flow and persist its single-use state. */
  async start(subject: string, input: StartInput) {
    validateConnectionRequest(input);
    const redirectUri = validateRedirect(
      input.redirectUri ?? this.allowedRedirects[0],
      this.allowedRedirects,
    );
    const adapter = this.providers.get(input.platform);
    const state = newState(),
      verifier = newVerifier(),
      hash = digestState(state),
      expiresAt = new Date(Date.now() + 10 * 60_000);
    const authorizationUrl = await adapter.authorizationUrl({
      state,
      codeChallenge: challenge(verifier),
      callbackUrl: this.callbackUrl,
    });
    try {
      const url = new URL(authorizationUrl);
      if (url.protocol !== 'https:' || url.username || url.password)
        throw new Error();
    } catch {
      throw new ServiceUnavailableException(
        'Invalid provider authorization URL',
      );
    }
    await this.brands.withAccess(subject, input.brandId, async (tx) => {
      await this.repository.createState(tx, {
        stateHash: hash,
        brandId: input.brandId,
        subject,
        platform: input.platform,
        redirectUri,
        verifierEncrypted: encryptSecret(verifier, this.key, `state:${hash}`),
        expiresAt,
        usedAt: null,
      });
    });
    return { authorizationUrl, expiresAt };
  }
  /** Consume OAuth state and complete or continue the provider connection. */
  async callback(input: CallbackInput): Promise<string> {
    assertValidCallback(input);
    const hash = digestState(input.state);
    const state = await this.repository.transaction(async (tx) => {
      const row = await this.repository.lockState(tx, hash);
      if (
        !row ||
        row.usedAt ||
        row.expiresAt <= new Date() ||
        !SOCIAL_PLATFORMS.includes(row.platform as SocialPlatform)
      )
        throw new BadRequestException('Invalid or expired OAuth state');
      validateRedirect(row.redirectUri, this.allowedRedirects);
      await this.repository.consumeState(tx, hash);
      return row;
    });
    const redirect = new URL(state.redirectUri);
    if (input.error !== undefined) {
      redirect.searchParams.set('oauth', 'error');
      return redirect.toString();
    }
    try {
      await this.brands.withAccess(state.subject, state.brandId, () =>
        Promise.resolve(),
      );
      const adapter = this.providers.get(state.platform as SocialPlatform);
      if (state.platform === 'FACEBOOK') {
        if (!supportsPageSelection(adapter))
          throw new ServiceUnavailableException(
            'Facebook Page selection unavailable',
          );
        const pending = await adapter.beginPageSelection({
          code: input.code as string,
          codeVerifier: decryptSecret(
            state.verifierEncrypted,
            this.key,
            `state:${hash}`,
          ),
          callbackUrl: this.callbackUrl,
        });
        validatePageSelectionCredentials(pending);
        const selectionId = newState();
        const selectionHash = digestState(selectionId);
        const expiresAt = new Date(Date.now() + 5 * 60_000);
        await this.brands.withAccess(
          state.subject,
          state.brandId,
          async (tx) => {
            await this.repository.createSelection(tx, {
              selectionHash,
              brandId: state.brandId,
              subject: state.subject,
              tokenEncrypted: encryptSecret(
                pending.pendingToken,
                this.key,
                `selection:${selectionHash}`,
              ),
              permissions: pending.permissions,
              expiresAt,
              usedAt: null,
            });
          },
        );
        redirect.searchParams.set('oauth', 'select_page');
        redirect.searchParams.set('selectionId', selectionId);
        return redirect.toString();
      }
      const identity = providerIdentity(
        await adapter.exchange({
          code: input.code as string,
          codeVerifier: decryptSecret(
            state.verifierEncrypted,
            this.key,
            `state:${hash}`,
          ),
          callbackUrl: this.callbackUrl,
        }),
      );
      await this.persistIdentity(
        state.subject,
        state.brandId,
        state.platform as SocialPlatform,
        identity,
      );
      redirect.searchParams.set('oauth', 'success');
    } catch {
      redirect.searchParams.set('oauth', 'error');
    }
    return redirect.toString();
  }
  /** Validate, encrypt and persist the provider identity for the authorized brand. */
  // Preserve promise rejections for synchronous validation or storage errors. skipcq: JS-0116
  private async persistIdentity(
    subject: string,
    brandId: string,
    platform: SocialPlatform,
    input: ProviderIdentity,
  ) {
    const identity = providerIdentity(input);
    const aad = `${brandId}:${platform}:${identity.providerAccountId}`;
    const data = {
      displayName: identity.displayName,
      accountHandle: identity.accountHandle ?? null,
      avatarUrl: identity.avatarUrl ?? null,
      status:
        identity.expiresAt && identity.expiresAt <= new Date()
          ? 'EXPIRED'
          : 'CONNECTED',
      permissions: identity.permissions,
      tokenEncrypted: encryptSecret(
        identity.accessToken,
        this.key,
        `${aad}:access`,
      ),
      refreshEncrypted: identity.refreshToken
        ? encryptSecret(identity.refreshToken, this.key, `${aad}:refresh`)
        : null,
      expiresAt: identity.expiresAt ?? null,
      updatedAt: new Date(),
    };
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const row = await this.repository.upsertAccount(
        tx,
        brandId,
        platform,
        identity.providerAccountId,
        data,
      );
      return {
        id: row.id,
        brandId: row.brandId,
        platform: row.platform,
        displayName: row.displayName,
        accountHandle: row.accountHandle,
        avatarUrl: row.avatarUrl,
        permissions: row.permissions,
        status: row.status,
      };
    });
  }
  /** Find a Page selection owned by the requesting subject. */
  private async locateSelection(subject: string, selectionId: string) {
    if (typeof selectionId !== 'string' || !statePattern.test(selectionId))
      throw new NotFoundException('Page selection not found');
    const hash = digestState(selectionId);
    const row = await this.repository.locateSelection(hash);
    if (!row || row.subject !== subject)
      throw new NotFoundException('Page selection not found');
    return { hash, brandId: row.brandId };
  }
  /** List the Pages available in an owned Facebook selection. */
  async listFacebookPages(subject: string, selectionId: string) {
    const { hash, brandId } = await this.locateSelection(subject, selectionId);
    const adapter = this.providers.get('FACEBOOK');
    if (!supportsPageSelection(adapter))
      throw new ServiceUnavailableException(
        'Facebook Page selection unavailable',
      );
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const row = await this.repository.findSelection(
        tx,
        hash,
        subject,
        brandId,
      );
      assertAvailableSelection(row);
      const pages = await adapter.listPages(
        decryptSecret(row.tokenEncrypted, this.key, `selection:${hash}`),
      );
      validateProviderPages(pages);
      return {
        brandId,
        pages: pages.map((page) => ({ id: page.id, name: page.name })),
        expiresAt: row.expiresAt,
      };
    });
  }
  /** Consume a Page selection and connect the chosen Facebook Page. */
  async selectFacebookPage(
    subject: string,
    selectionId: string,
    pageId: string,
  ) {
    if (typeof pageId !== 'string' || !/^\d{1,64}$/.test(pageId))
      throw new BadRequestException('Invalid Facebook Page');
    const { hash, brandId } = await this.locateSelection(subject, selectionId);
    const adapter = this.providers.get('FACEBOOK');
    if (!supportsPageSelection(adapter))
      throw new ServiceUnavailableException(
        'Facebook Page selection unavailable',
      );
    const pending = await this.brands.withAccess(
      subject,
      brandId,
      async (tx) => {
        const row = await this.repository.lockSelection(
          tx,
          hash,
          subject,
          brandId,
        );
        assertAvailableSelection(row);
        if (
          !Array.isArray(row.permissions) ||
          row.permissions.some((value) => typeof value !== 'string')
        )
          throw new ServiceUnavailableException('Invalid provider permissions');
        const token = decryptSecret(
          row.tokenEncrypted,
          this.key,
          `selection:${hash}`,
        );
        await this.repository.consumeSelection(tx, hash);
        return { token, permissions: row.permissions as string[] };
      },
    );
    const identity = await adapter.selectPage(
      pending.token,
      pageId,
      pending.permissions,
    );
    if (identity.providerAccountId !== pageId)
      throw new ServiceUnavailableException('Invalid provider identity');
    return this.persistIdentity(subject, brandId, 'FACEBOOK', identity);
  }
  /** List social accounts visible to the brand member. */
  list(subject: string, brandId: string) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const rows = await this.repository.list(tx, brandId);
      return rows.map((row) => ({
        id: row.id,
        brandId: row.brandId,
        platform: row.platform,
        displayName: row.displayName,
        accountHandle: row.accountHandle,
        avatarUrl: row.avatarUrl,
        permissions: row.permissions,
        status: effectiveAccountStatus(row),
      }));
    });
  }
  /** Trusted server-only callback: it must return a sanitized DTO and must not log credentials. */
  async withConnectedAccount<T>(
    subject: string,
    id: string,
    platform: SocialPlatform,
    operation: (account: {
      id: string;
      brandId: string;
      providerAccountId: string;
      accessToken: string;
      permissions: unknown;
    }) => Promise<T>,
  ): Promise<T> {
    if (!isUuid(id) || !SOCIAL_PLATFORMS.includes(platform))
      throw new BadRequestException('Invalid social account');
    const found = await this.repository.findAccountBrandId(id);
    if (!found) throw new NotFoundException('Social account not found');
    try {
      return await this.brands.withAccess(
        subject,
        found.brandId,
        async (tx) => {
          const account = await this.repository.findAccountForShare(
            tx,
            id,
            found.brandId,
          );
          assertConnectedAccount(account, platform);
          const aad = `${account.brandId}:${account.platform}:${account.providerAccountId}:access`;
          return operation({
            id: account.id,
            brandId: account.brandId,
            providerAccountId: account.providerAccountId,
            accessToken: decryptSecret(account.tokenEncrypted, this.key, aad),
            permissions: account.permissions,
          });
        },
      );
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Social account not found');
      throw error;
    }
  }
  /** Disconnect a social account locally after authorization. */
  async disconnect(subject: string, id: string): Promise<void> {
    if (!isUuid(id)) throw new BadRequestException('Invalid social account ID');
    const found = await this.repository.findAccountBrandId(id);
    if (!found) throw new NotFoundException('Social account not found');
    try {
      await this.brands.withAccess(subject, found.brandId, async (tx) => {
        const updated = await this.repository.disconnect(tx, id, found.brandId);
        if (!updated) throw new NotFoundException('Social account not found');
      });
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Social account not found');
      throw error;
    }
  }
}
