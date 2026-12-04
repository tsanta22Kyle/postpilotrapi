import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { DesignsController } from './designs.controller.js';
import { DesignsService } from './designs.service.js';
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [DesignsController],
  providers: [DesignsService],
  exports: [DesignsService],
})
export class DesignsModule {}
