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
import { parseBrandInput, parsePagination } from './brand-input.js';
import { BrandsService } from './brands.service.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('brands')
export class BrandsController {
  constructor(private readonly brands: BrandsService) {}
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.brands.create(req.auth.subject, parseBrandInput(body, true));
  }
  @Get() list(
    @Req() req: AuthenticatedRequest,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    const page = parsePagination(cursor, limit);
    return this.brands.list(req.auth.subject, page.cursor, page.limit);
  }
  @Get(':id') get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.brands.get(req.auth.subject, id);
  }
  @Patch(':id') update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.brands.update(
      req.auth.subject,
      id,
      parseBrandInput(body, false),
    );
  }
  @Delete(':id') @HttpCode(204) async archive(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.brands.archive(req.auth.subject, id);
  }
}
