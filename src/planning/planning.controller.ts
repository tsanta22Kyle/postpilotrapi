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
/** Expose authenticated campaign planning routes. */
@Controller('campaigns/:campaignId/planning')
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}
  /** Return the campaign plan visible to the requester. */
  @Get() get(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    return this.planning.get(req.auth.subject, campaignId);
  }
  /** Validate and replace an editable campaign plan. */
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
  /** Report that automated planning generation is unavailable. */
  @Post() @HttpCode(501) generate() {
    throw new NotImplementedException('Planning generation is not available');
  }
  /** Approve a campaign plan and create its planned posts. */
  @Post('approve') @HttpCode(200) approve(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    return this.planning.approve(req.auth.subject, campaignId);
  }
}
