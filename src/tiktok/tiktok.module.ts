import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SocialAccountsModule } from '../social-accounts/social-accounts.module.js';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import { TikTokAdapter } from './tiktok-adapter.js';
import { TikTokCreatorController } from './tiktok-creator.controller.js';

/** Register the TikTok adapter when this module is initialized. */
@Injectable()
export class TikTokRegistration implements OnModuleInit {
  constructor(
    private readonly providers: SocialProviderRegistry,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.providers.register(
      'TIKTOK',
      new TikTokAdapter({
        clientKey: this.config.getOrThrow<string>('TIKTOK_CLIENT_KEY'),
        clientSecret: this.config.getOrThrow<string>('TIKTOK_CLIENT_SECRET'),
        verifiedMediaPrefix: this.config.getOrThrow<string>(
          'TIKTOK_VERIFIED_MEDIA_PREFIX',
        ),
      }),
    );
  }
}
@Module({
  imports: [SocialAccountsModule],
  controllers: [TikTokCreatorController],
  providers: [TikTokRegistration],
})
export class TikTokModule {} // skipcq: JS-0327
