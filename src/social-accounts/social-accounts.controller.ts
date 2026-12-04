import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Redirect,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/auth.guard.js';
import { SocialAccountsService } from './social-accounts.service.js';
import type { SocialPlatform } from './social-provider.js';
type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('social-accounts')
export class SocialAccountsController {
  constructor(private readonly accounts: SocialAccountsService) {}
  @Get() list(
    @Req() req: AuthenticatedRequest,
    @Query('brandId') brandId: string,
  ) {
    return this.accounts.list(req.auth.subject, brandId);
  }
  @Post('connect') @HttpCode(200) start(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: { brandId: string; platform: SocialPlatform; redirectUri?: string },
  ) {
    return this.accounts.start(req.auth.subject, body);
  }
  @Public() @Get('callback') @Redirect(undefined, 302) async callback(
    @Query() query: { state: unknown; code?: unknown; error?: unknown },
  ) {
    return { url: await this.accounts.callback(query) };
  }
  @Get('facebook/page-selections/:selectionId') listFacebookPages(
    @Req() req: AuthenticatedRequest,
    @Param('selectionId') selectionId: string,
  ) {
    return this.accounts.listFacebookPages(req.auth.subject, selectionId);
  }
  @Post('facebook/page-selections/:selectionId')
  @HttpCode(200)
  selectFacebookPage(
    @Req() req: AuthenticatedRequest,
    @Param('selectionId') selectionId: string,
    @Body() body: unknown,
  ) {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      typeof (body as { pageId?: unknown }).pageId !== 'string'
    )
      throw new BadRequestException('Invalid Facebook Page selection');
    return this.accounts.selectFacebookPage(
      req.auth.subject,
      selectionId,
      (body as { pageId: string }).pageId,
    );
  }
  @Delete(':id') @HttpCode(204) async disconnect(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.accounts.disconnect(req.auth.subject, id);
  }
}
