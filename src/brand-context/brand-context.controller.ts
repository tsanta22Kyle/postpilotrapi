import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { BrandContextService } from './brand-context.service.js';
import { parseContext } from './context-input.js';
type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('brands/:brandId/context')
export class BrandContextController {
  constructor(private readonly context: BrandContextService) {}
  @Get() get(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
  ) {
    return this.context.get(req.auth.subject, brandId);
  }
  @Put() replace(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    return this.context.replace(req.auth.subject, brandId, parseContext(body));
  }
}
