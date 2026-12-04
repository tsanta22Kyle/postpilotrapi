import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotImplementedException,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { parseDesignInput, parseIfMatch } from './design-input.js';
import { DesignsService } from './designs.service.js';

type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('posts/:postId/design')
export class DesignsController {
  constructor(private readonly designs: DesignsService) {}
  @Get() async get(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const design = await this.designs.get(req.auth.subject, postId);
    response.setHeader('ETag', `"${design.version}"`);
    return design;
  }
  @Put() async save(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Headers('if-match') ifMatch: unknown,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const design = await this.designs.save(
      req.auth.subject,
      postId,
      parseIfMatch(ifMatch),
      parseDesignInput(body),
    );
    response.setHeader('ETag', `"${design.version}"`);
    return design;
  }
  @Post('preview') @HttpCode(501) preview() {
    throw new NotImplementedException(
      'Design preview rendering is not available',
    );
  }
}
