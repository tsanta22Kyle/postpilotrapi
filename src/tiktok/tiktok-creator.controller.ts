import {
  Controller,
  Get,
  Param,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SocialAccountsService } from '../social-accounts/social-accounts.service.js';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import type { TikTokAdapter } from './tiktok-adapter.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };
/** Expose creator publication settings for an authorized TikTok account. */
@Controller('social-accounts/:socialAccountId/tiktok-creator-info')
export class TikTokCreatorController {
  constructor(
    private readonly accounts: SocialAccountsService,
    private readonly providers: SocialProviderRegistry,
  ) {}
  /** Retrieve the creator settings needed to choose publication options. */
  @Get()
  // Keep provider lookup errors as promise rejections. skipcq: JS-0116
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('socialAccountId') accountId: string,
  ) {
    const provider = this.providers.get('TIKTOK');
    if (
      !('creatorInfo' in provider) ||
      typeof provider.creatorInfo !== 'function'
    )
      throw new ServiceUnavailableException(
        'TikTok creator information unavailable',
      );
    const adapter = provider as TikTokAdapter;
    return this.accounts.withConnectedAccount(
      req.auth.subject,
      accountId,
      'TIKTOK',
      async (account) => {
        const creator = await adapter.creatorInfo(account.accessToken);
        return {
          creatorUsername: creator.username,
          creatorDisplayName: creator.nickname,
          privacyLevels: creator.privacyOptions,
          commentsAllowed: !creator.commentDisabled,
        };
      },
    );
  }
}
