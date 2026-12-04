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
import {
  parseCreatePost,
  parsePostFilters,
  parseUpdatePost,
} from './post-input.js';
import { PostsService } from './posts.service.js';
type AuthenticatedRequest = Request & { auth: { subject: string } };
@Controller('posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.posts.create(req.auth.subject, parseCreatePost(body));
  }
  @Get() list(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.posts.list(req.auth.subject, parsePostFilters(query));
  }
  @Get(':id') get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.posts.get(req.auth.subject, id);
  }
  @Patch(':id') update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.posts.update(req.auth.subject, id, parseUpdatePost(body));
  }
  @Delete(':id') @HttpCode(204) async delete(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.posts.delete(req.auth.subject, id);
  }
}
