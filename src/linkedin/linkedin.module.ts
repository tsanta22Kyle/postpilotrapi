import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SocialAccountsModule } from '../social-accounts/social-accounts.module.js';
import { SocialProviderRegistry } from '../social-accounts/social-provider.js';
import { LinkedInAdapter } from './linkedin-adapter.js';

/** Register the LinkedIn adapter when this module is initialized. */
@Injectable()
export class LinkedInRegistration implements OnModuleInit {
  constructor(
    private readonly providers: SocialProviderRegistry,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.providers.register(
      'LINKEDIN',
      new LinkedInAdapter({
        clientId: this.config.getOrThrow<string>('LINKEDIN_CLIENT_ID'),
        clientSecret: this.config.getOrThrow<string>('LINKEDIN_CLIENT_SECRET'),
        apiVersion: this.config.getOrThrow<string>('LINKEDIN_API_VERSION'),
      }),
    );
  }
}
@Module({ imports: [SocialAccountsModule], providers: [LinkedInRegistration] })
export class LinkedInModule {} // skipcq: JS-0327
