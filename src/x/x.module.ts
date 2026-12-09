import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SocialAccountsModule } from '../social-accounts/social-accounts.module.js';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import { XAdapter } from './x-adapter.js';

/** Register the X adapter when this module is initialized. */
@Injectable()
export class XRegistration implements OnModuleInit {
  constructor(
    private readonly providers: SocialProviderRegistry,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.providers.register(
      'X',
      new XAdapter({
        clientId: this.config.getOrThrow<string>('X_CLIENT_ID'),
        clientSecret: this.config.getOrThrow<string>('X_CLIENT_SECRET'),
      }),
    );
  }
}
@Module({ imports: [SocialAccountsModule], providers: [XRegistration] })
export class XModule {} // skipcq: JS-0327
