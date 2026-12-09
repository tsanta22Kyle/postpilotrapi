import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { CoreModule } from '../core/core.module.js';
import { PlanningController } from './planning.controller.js';
import { PlanningService } from './planning.service.js';
import { PlanningRepository } from './planning.repository.js';
/** Wire campaign planning persistence and HTTP routes. */
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [PlanningController],
  providers: [PlanningService, PlanningRepository],
  exports: [PlanningService],
})
export class PlanningModule {} // skipcq: JS-0327
