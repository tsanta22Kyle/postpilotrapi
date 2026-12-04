import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { SocialAccountsController } from './social-accounts.controller.js';
import { SocialAccountsService } from './social-accounts.service.js';
import { SocialProviderRegistry } from './social-provider.js';

@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [SocialAccountsController],
  providers: [SocialAccountsService, SocialProviderRegistry],
  exports: [SocialProviderRegistry, SocialAccountsService],
})
export class SocialAccountsModule {}
