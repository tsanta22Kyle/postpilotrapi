import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { CoreModule } from '../core/core.module.js';
import { PlanningController } from './planning.controller.js';
import { PlanningService } from './planning.service.js';
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [PlanningController],
  providers: [PlanningService],
  exports: [PlanningService],
})
export class PlanningModule {}
