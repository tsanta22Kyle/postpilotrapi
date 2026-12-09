import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SocialAccountsModule } from '../social-accounts/social-accounts.module.js';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import { PinterestAdapter } from './pinterest-adapter.js';
import { PinterestBoardsController } from './pinterest-boards.controller.js';

/** Register the Pinterest adapter when this module is initialized. */
@Injectable()
export class PinterestRegistration implements OnModuleInit {
  constructor(
    private readonly providers: SocialProviderRegistry,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.providers.register(
      'PINTEREST',
      new PinterestAdapter({
        clientId: this.config.getOrThrow<string>('PINTEREST_CLIENT_ID'),
        clientSecret: this.config.getOrThrow<string>('PINTEREST_CLIENT_SECRET'),
      }),
    );
  }
}
@Module({
  imports: [SocialAccountsModule],
  controllers: [PinterestBoardsController],
  providers: [PinterestRegistration],
})
export class PinterestModule {} // skipcq: JS-0327
