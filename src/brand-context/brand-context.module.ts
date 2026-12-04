import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { BrandContextController } from './brand-context.controller.js';
import { BrandContextService } from './brand-context.service.js';
@Module({
  imports: [BrandsModule],
  controllers: [BrandContextController],
  providers: [BrandContextService],
  exports: [BrandContextService],
})
export class BrandContextModule {}
