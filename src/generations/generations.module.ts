import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsModule } from '../brands/brands.module.js';
import { GenerationsController } from './generations.controller.js';
import { GenerationsService } from './generations.service.js';
import { GenerationsRepository } from './generations.repository.js';
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [GenerationsController],
  providers: [GenerationsService, GenerationsRepository],
})
export class GenerationsModule {} // skipcq: JS-0327
