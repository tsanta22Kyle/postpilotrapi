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
import { DatabaseService } from '../core/database.service.js';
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
function providerIdentity(value: ProviderIdentity): ProviderIdentity {
  if (
    !value ||
    typeof value.providerAccountId !== 'string' ||
    !value.providerAccountId ||
    value.providerAccountId.length > 256 ||
    typeof value.displayName !== 'string' ||
    !value.displayName ||
    value.displayName.length > 200 ||
    typeof value.accessToken !== 'string' ||
    !value.accessToken ||
    value.accessToken.length > 16384 ||
    (value.refreshToken != null &&
      (typeof value.refreshToken !== 'string' ||
        !value.refreshToken ||
        value.refreshToken.length > 16384)) ||
    (value.expiresAt != null &&
      (!(value.expiresAt instanceof Date) ||
        !Number.isFinite(value.expiresAt.getTime()))) ||
    !Array.isArray(value.permissions) ||
    value.permissions.length > 100 ||
    value.permissions.some(
      (p) => typeof p !== 'string' || !p || p.length > 256,
    ) ||
    (value.accountHandle != null &&
      (typeof value.accountHandle !== 'string' ||
        value.accountHandle.length > 256))
  )
    throw new ServiceUnavailableException('Invalid provider identity');
  if (value.avatarUrl != null) {
    try {
      const url = new URL(value.avatarUrl);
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
  return value;
}

@Injectable()
export class SocialAccountsService implements OnModuleInit, OnModuleDestroy {
  private readonly key: Buffer;
  private readonly callbackUrl: string;
  private readonly allowedRedirects: string[];
  private readonly logger = new Logger(SocialAccountsService.name);
  private cleanupTimer?: ReturnType<typeof setInterval>;
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandsService,
    config: ConfigService,
    private readonly providers: SocialProviderRegistry,
  ) {
    this.key = parseKey(
      config.getOrThrow<string>('SOCIAL_TOKEN_ENCRYPTION_KEY'),
    );
    this.callbackUrl = config.getOrThrow<string>('SOCIAL_OAUTH_CALLBACK_URL');
    try {
      const url = new URL(this.callbackUrl);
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
  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => {
      void this.purgeExpired().catch(() =>
        this.logger.warn('Expired OAuth state cleanup failed'),
      );
    }, 60_000);
    this.cleanupTimer.unref();
  }
  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
  async purgeExpired(): Promise<void> {
    const now = new Date();
    await this.db.db.orm.public.SocialPageSelection.where((row) =>
      row.expiresAt.lt(now),
    ).deleteAll();
    await this.db.db.orm.public.SocialOAuthState.where((row) =>
      row.expiresAt.lt(now),
    ).deleteAll();
  }
  async start(subject: string, input: StartInput) {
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
      await tx.orm.public.SocialOAuthState.create({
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
  async callback(input: CallbackInput): Promise<string> {
    if (
      !input ||
      typeof input.state !== 'string' ||
      !statePattern.test(input.state) ||
      (typeof input.code !== 'string' && typeof input.error !== 'string') ||
      (input.code !== undefined &&
        (typeof input.code !== 'string' ||
          !input.code ||
          input.code.length > 4096)) ||
      (input.error !== undefined &&
        (typeof input.error !== 'string' ||
          !input.error ||
          input.error.length > 1000)) ||
      (input.code !== undefined && input.error !== undefined)
    )
      throw new BadRequestException('Invalid OAuth callback');
    const hash = digestState(input.state);
    const state = await this.db.db.transaction(async (tx) => {
      const row = await tx.orm.public.SocialOAuthState.where({
        stateHash: hash,
      })
        .forNoKeyUpdate()
        .first();
      if (
        !row ||
        row.usedAt ||
        row.expiresAt <= new Date() ||
        !SOCIAL_PLATFORMS.includes(row.platform as SocialPlatform)
      )
        throw new BadRequestException('Invalid or expired OAuth state');
      validateRedirect(row.redirectUri, this.allowedRedirects);
      await tx.orm.public.SocialOAuthState.where({ stateHash: hash }).update({
        usedAt: new Date(),
        verifierEncrypted: '',
      });
      return row;
    });
    const redirect = new URL(state.redirectUri);
    if (input.error !== undefined) {
      redirect.searchParams.set('oauth', 'error');
      return redirect.toString();
    }
    try {
      await this.brands.withAccess(
        state.subject,
        state.brandId,
        async () => undefined,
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
        if (
          !pending ||
          typeof pending.pendingToken !== 'string' ||
          !pending.pendingToken ||
          pending.pendingToken.length > 16384 ||
          !Array.isArray(pending.permissions) ||
          pending.permissions.length > 100 ||
          pending.permissions.some(
            (value) =>
              typeof value !== 'string' || !value || value.length > 256,
          )
        )
          throw new ServiceUnavailableException('Invalid provider credentials');
        const selectionId = newState();
        const selectionHash = digestState(selectionId);
        const expiresAt = new Date(Date.now() + 5 * 60_000);
        await this.brands.withAccess(
          state.subject,
          state.brandId,
          async (tx) => {
            await tx.orm.public.SocialPageSelection.create({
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
      const row = await tx.orm.public.SocialAccount.where({
        brandId,
        platform,
        providerAccountId: identity.providerAccountId,
      }).upsert({
        create: {
          brandId,
          platform,
          providerAccountId: identity.providerAccountId,
          ...data,
        },
        update: data,
      });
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
  private async locateSelection(subject: string, selectionId: string) {
    if (typeof selectionId !== 'string' || !statePattern.test(selectionId))
      throw new NotFoundException('Page selection not found');
    const hash = digestState(selectionId);
    const row = await this.db.db.orm.public.SocialPageSelection.where({
      selectionHash: hash,
    })
      .select('brandId', 'subject')
      .first();
    if (!row || row.subject !== subject)
      throw new NotFoundException('Page selection not found');
    return { hash, brandId: row.brandId };
  }
  async listFacebookPages(subject: string, selectionId: string) {
    const { hash, brandId } = await this.locateSelection(subject, selectionId);
    const adapter = this.providers.get('FACEBOOK');
    if (!supportsPageSelection(adapter))
      throw new ServiceUnavailableException(
        'Facebook Page selection unavailable',
      );
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const row = await tx.orm.public.SocialPageSelection.where({
        selectionHash: hash,
        subject,
        brandId,
      })
        .forShare()
        .first();
      if (!row || row.usedAt || row.expiresAt <= new Date())
        throw new NotFoundException('Page selection not found');
      const pages = await adapter.listPages(
        decryptSecret(row.tokenEncrypted, this.key, `selection:${hash}`),
      );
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
      return {
        brandId,
        pages: pages.map((page) => ({ id: page.id, name: page.name })),
        expiresAt: row.expiresAt,
      };
    });
  }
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
        const row = await tx.orm.public.SocialPageSelection.where({
          selectionHash: hash,
          subject,
          brandId,
        })
          .forNoKeyUpdate()
          .first();
        if (!row || row.usedAt || row.expiresAt <= new Date())
          throw new NotFoundException('Page selection not found');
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
        await tx.orm.public.SocialPageSelection.where({
          selectionHash: hash,
        }).update({ usedAt: new Date(), tokenEncrypted: '' });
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
  async list(subject: string, brandId: string) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const rows = await tx.orm.public.SocialAccount.where({ brandId }).all();
      return rows.map((row) => ({
        id: row.id,
        brandId: row.brandId,
        platform: row.platform,
        displayName: row.displayName,
        accountHandle: row.accountHandle,
        avatarUrl: row.avatarUrl,
        permissions: row.permissions,
        status:
          row.status === 'CONNECTED' &&
          row.expiresAt &&
          row.expiresAt <= new Date()
            ? 'EXPIRED'
            : row.status,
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
    const found = await this.db.db.orm.public.SocialAccount.where({ id })
      .select('brandId')
      .first();
    if (!found) throw new NotFoundException('Social account not found');
    try {
      return await this.brands.withAccess(
        subject,
        found.brandId,
        async (tx) => {
          const account = await tx.orm.public.SocialAccount.where({
            id,
            brandId: found.brandId,
          })
            .forShare()
            .first();
          if (!account || account.platform !== platform)
            throw new NotFoundException('Social account not found');
          if (
            account.status !== 'CONNECTED' ||
            !account.tokenEncrypted ||
            (account.expiresAt && account.expiresAt <= new Date())
          )
            throw new ConflictException('Social account is not connected');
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
  async disconnect(subject: string, id: string): Promise<void> {
    if (!isUuid(id)) throw new BadRequestException('Invalid social account ID');
    const found = await this.db.db.orm.public.SocialAccount.where({ id })
      .select('brandId')
      .first();
    if (!found) throw new NotFoundException('Social account not found');
    try {
      await this.brands.withAccess(subject, found.brandId, async (tx) => {
        const updated = await tx.orm.public.SocialAccount.where({
          id,
          brandId: found.brandId,
        }).update({
          status: 'DISCONNECTED',
          tokenEncrypted: null,
          refreshEncrypted: null,
          updatedAt: new Date(),
        });
        if (!updated) throw new NotFoundException('Social account not found');
      });
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Social account not found');
      throw error;
    }
  }
}
