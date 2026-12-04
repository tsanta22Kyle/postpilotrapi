import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotImplementedException,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { parsePlanningInput } from './planning-input.js';
import { PlanningService } from './planning.service.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('campaigns/:campaignId/planning')
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}
  @Get() get(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    return this.planning.get(req.auth.subject, campaignId);
  }
  @Put() save(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
    @Body() body: unknown,
  ) {
    return this.planning.save(
      req.auth.subject,
      campaignId,
      parsePlanningInput(body),
    );
  }
  @Post() @HttpCode(501) generate() {
    throw new NotImplementedException('Planning generation is not available');
  }
  @Post('approve') @HttpCode(200) approve(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    return this.planning.approve(req.auth.subject, campaignId);
  }
}
