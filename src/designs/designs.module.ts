import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { DesignsController } from './designs.controller.js';
import { DesignsService } from './designs.service.js';
import { DesignsRepository } from './designs.repository.js';
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [DesignsController],
  providers: [DesignsService, DesignsRepository],
  exports: [DesignsService],
})
export class DesignsModule {} // skipcq: JS-0327
