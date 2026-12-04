import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotImplementedException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { parseGenerationRequest } from './generation-input.js';
import { GenerationsService } from './generations.service.js';
type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller()
export class GenerationsController {
  constructor(private readonly generations: GenerationsService) {}
  @Post('posts/:postId/generations') @HttpCode(202) generate(
    @Param('postId') _postId: string,
    @Body() body: unknown,
  ) {
    parseGenerationRequest(body);
    throw new NotImplementedException('Generation is not available');
  }
  @Get('generations/:generationId') get(
    @Req() req: AuthenticatedRequest,
    @Param('generationId') id: string,
  ) {
    return this.generations.get(req.auth.subject, id);
  }
  @Post('generations/:generationId/cancel') @HttpCode(202) cancel(
    @Req() req: AuthenticatedRequest,
    @Param('generationId') id: string,
  ) {
    return this.generations.cancel(req.auth.subject, id);
  }
}
