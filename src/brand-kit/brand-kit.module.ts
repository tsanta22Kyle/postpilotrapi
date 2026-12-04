import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { BrandKitController } from './brand-kit.controller.js';
import { BrandKitService } from './brand-kit.service.js';

@Module({
  imports: [BrandsModule],
  controllers: [BrandKitController],
  providers: [BrandKitService],
  exports: [BrandKitService],
})
export class BrandKitModule {}
