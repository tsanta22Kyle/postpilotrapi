import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { GenerationsController } from './generations.controller.js';
import { GenerationsService } from './generations.service.js';
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [GenerationsController],
  providers: [GenerationsService],
})
export class GenerationsModule {}
