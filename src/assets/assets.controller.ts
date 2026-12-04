import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { parsePagination } from '../brands/brand-input.js';
import { BadRequestException } from '@nestjs/common';
import { parseAssetUpload } from './asset-input.js';
import { AssetsService } from './assets.service.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('brands/:brandId/assets')
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}
  @Post() requestUpload(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    return this.assets.requestUpload(
      req.auth.subject,
      brandId,
      parseAssetUpload(body),
    );
  }
  @Get() list(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Query('type') type: unknown,
    @Query('search') search: unknown,
    @Query('cursor') cursor: unknown,
    @Query('limit') limit: unknown,
  ) {
    if (
      type !== undefined &&
      (typeof type !== 'string' ||
        !['IMAGE', 'VIDEO', 'LOGO', 'ILLUSTRATION', 'FONT', 'OTHER'].includes(
          type,
        ))
    )
      throw new BadRequestException('Invalid asset type');
    if (
      search !== undefined &&
      (typeof search !== 'string' || search.length > 255)
    )
      throw new BadRequestException('Invalid search');
    return this.assets.list(req.auth.subject, brandId, {
      ...parsePagination(cursor, limit),
      type: type as string | undefined,
      search: search as string | undefined,
    });
  }
  @Get(':assetId') get(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Param('assetId') assetId: string,
  ) {
    return this.assets.get(req.auth.subject, brandId, assetId);
  }
  @Post(':assetId/complete-upload') @HttpCode(202) complete(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Param('assetId') assetId: string,
  ) {
    return this.assets.completeUpload(req.auth.subject, brandId, assetId);
  }
  @Delete(':assetId') @HttpCode(204) async remove(
    @Req() req: AuthenticatedRequest,
    @Param('brandId') brandId: string,
    @Param('assetId') assetId: string,
  ) {
    await this.assets.remove(req.auth.subject, brandId, assetId);
  }
}
