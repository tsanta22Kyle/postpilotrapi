import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { CampaignsController } from './campaigns.controller.js';
import { CampaignsService } from './campaigns.service.js';
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [CampaignsController],
  providers: [CampaignsService],
  exports: [CampaignsService],
})
export class CampaignsModule {}
