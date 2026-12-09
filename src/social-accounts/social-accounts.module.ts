import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { SocialAccountsController } from './social-accounts.controller.js';
import { SocialAccountsService } from './social-accounts.service.js';
import { SocialAccountsRepository } from './social-accounts.repository.js';
import { SocialProviderRegistry } from './social-provider.js';

@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [SocialAccountsController],
  providers: [
    SocialAccountsService,
    SocialAccountsRepository,
    SocialProviderRegistry,
  ],
  exports: [SocialProviderRegistry, SocialAccountsService],
})
export class SocialAccountsModule {} // skipcq: JS-0327
