import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { BrandKitController } from './brand-kit.controller.js';
import { BrandKitService } from './brand-kit.service.js';
import { BrandKitRepository } from './brand-kit.repository.js';

@Module({
  imports: [BrandsModule],
  controllers: [BrandKitController],
  providers: [BrandKitService, BrandKitRepository],
  exports: [BrandKitService],
})
export class BrandKitModule {} // skipcq: JS-0327
