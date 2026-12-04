import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { BrandKitService } from './brand-kit.service.js';
import { parseBrandKit } from './brand-kit-input.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('brands/:brandId/brand-kit')
export class BrandKitController {
  constructor(private readonly kits: BrandKitService) {}
  @Get() get(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
  ) {
    return this.kits.get(req.auth.subject, brandId);
  }
  @Put() replace(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    return this.kits.replace(req.auth.subject, brandId, parseBrandKit(body));
  }
}
