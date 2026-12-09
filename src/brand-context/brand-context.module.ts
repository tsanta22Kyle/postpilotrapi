import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { BrandContextController } from './brand-context.controller.js';
import { BrandContextService } from './brand-context.service.js';
import { BrandContextRepository } from './brand-context.repository.js';
@Module({
  imports: [BrandsModule],
  controllers: [BrandContextController],
  providers: [BrandContextService, BrandContextRepository],
  exports: [BrandContextService],
})
export class BrandContextModule {} // skipcq: JS-0327
