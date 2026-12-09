import { Injectable, NotImplementedException } from '@nestjs/common';

export const SOCIAL_PLATFORMS = [
  'INSTAGRAM',
  'FACEBOOK',
  'LINKEDIN',
  'TIKTOK',
  'X',
  'PINTEREST',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
/** Provider identity and credentials to validate and encrypt before persistence. */
export interface ProviderIdentity {
  providerAccountId: string;
  displayName: string;
  accountHandle?: string | null;
  avatarUrl?: string | null;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  permissions: string[];
}
/** OAuth operations shared by supported social providers. */
export interface SocialProvider {
  authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    callbackUrl: string;
  }): Promise<string>;
  exchange(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<ProviderIdentity>;
}

/** Server-only continuation; pendingToken must never be returned to the browser. */
export interface SocialPageSelectionProvider extends SocialProvider {
  beginPageSelection(input: {
    code: string;
    codeVerifier: string;
    callbackUrl: string;
  }): Promise<{ pendingToken: string; permissions: string[] }>;
  listPages(pendingToken: string): Promise<Array<{ id: string; name: string }>>;
  selectPage(
    pendingToken: string,
    pageId: string,
    permissions: string[],
  ): Promise<ProviderIdentity>;
}

/** Detect providers that support an explicit Page selection step. */
export function supportsPageSelection(
  provider: SocialProvider,
): provider is SocialPageSelectionProvider {
  const candidate = provider as Partial<SocialPageSelectionProvider>;
  return (
    typeof candidate.beginPageSelection === 'function' &&
    typeof candidate.listPages === 'function' &&
    typeof candidate.selectPage === 'function'
  );
}

/** Resolve the provider registered for each supported social platform. */
@Injectable()
export class SocialProviderRegistry {
  private readonly providers = new Map<SocialPlatform, SocialProvider>();
  /** Register one provider implementation for a social platform. */
  register(platform: SocialPlatform, provider: SocialProvider): void {
    if (this.providers.has(platform))
      throw new Error('Provider already registered');
    this.providers.set(platform, provider);
  }
  /** Retrieve the configured provider for a social platform. */
  get(platform: SocialPlatform): SocialProvider {
    const provider = this.providers.get(platform);
    if (!provider)
      throw new NotImplementedException('Social provider is not configured');
    return provider;
  }
}
