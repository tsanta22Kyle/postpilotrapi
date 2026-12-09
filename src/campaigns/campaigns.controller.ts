import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { parsePagination } from '../brands/brand-input.js';
import { parseCampaignInput } from './campaign-input.js';
import { CampaignsService } from './campaigns.service.js';
type AuthenticatedRequest = Request & { auth: { subject: string } };
/** Expose authenticated campaign management routes. */
@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}
  /** Validate input and create a campaign for an authorized brand. */
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.campaigns.create(
      req.auth.subject,
      parseCampaignInput(body, true),
    );
  }
  /** List campaigns of an authorized brand using cursor pagination. */
  @Get() list(
    @Req() req: AuthenticatedRequest,
    @Query('brandId') brandId: string,
    @Query('status') status: unknown,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    const page = parsePagination(cursor, limit);
    return this.campaigns.list(
      req.auth.subject,
      brandId,
      status,
      page.cursor,
      page.limit,
    );
  }
  /** Return a campaign visible to the requester. */
  @Get(':id') get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.campaigns.get(req.auth.subject, id);
  }
  /** Validate changes and update an authorized campaign. */
  @Patch(':id') update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.campaigns.update(
      req.auth.subject,
      id,
      parseCampaignInput(body, false),
    );
  }
  /** Archive an authorized campaign. */
  @Delete(':id') @HttpCode(204) async archive(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.campaigns.archive(req.auth.subject, id);
  }
}
