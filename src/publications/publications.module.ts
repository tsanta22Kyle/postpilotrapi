import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { BrandsModule } from '../brands/brands.module.js';
import { CoreModule } from '../core/core.module.js';
import { PublicationsService } from './publications.service.js';
import { PublicationsRepository } from './publications.repository.js';
type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller()
export class PublicationsController {
  constructor(private readonly publications: PublicationsService) {}
  @Post('posts/:postId/publications')
  @HttpCode(202)
  schedule(
    @Req() req: AuthenticatedRequest,
    @Param('postId') id: string,
    @Body() body: unknown,
  ) {
    return this.publications.schedule(req.auth.subject, id, body);
  }
  @Get('publications') list(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.publications.list(req.auth.subject, query);
  }
  @Get('publications/:publicationId') get(
    @Req() req: AuthenticatedRequest,
    @Param('publicationId') id: string,
  ) {
    return this.publications.get(req.auth.subject, id);
  }
  @Delete('publications/:publicationId') @HttpCode(204) cancel(
    @Req() req: AuthenticatedRequest,
    @Param('publicationId') id: string,
  ) {
    return this.publications.cancel(req.auth.subject, id);
  }
  @Post('publications/:publicationId/retry') @HttpCode(202) retry(
    @Req() req: AuthenticatedRequest,
    @Param('publicationId') id: string,
  ) {
    return this.publications.retry(req.auth.subject, id);
  }
}
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [PublicationsController],
  providers: [PublicationsService, PublicationsRepository],
})
export class PublicationsModule {} // skipcq: JS-0327
