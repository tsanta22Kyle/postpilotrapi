import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { BrandsController } from './brands.controller.js';
import { BrandsService } from './brands.service.js';
import { BrandsRepository } from './brands.repository.js';

/** Wire brand authorization, persistence and HTTP routes. */
@Module({
  imports: [CoreModule],
  controllers: [BrandsController],
  providers: [BrandsService, BrandsRepository],
  exports: [BrandsService],
})
export class BrandsModule {} // skipcq: JS-0327
