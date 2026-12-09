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
/** Expose authenticated post management routes. */
@Controller('posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}
  /** Validate input and create a draft post. */
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.posts.create(req.auth.subject, parseCreatePost(body));
  }
  /** Validate filters and list posts visible to the requester. */
  @Get() list(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.posts.list(req.auth.subject, parsePostFilters(query));
  }
  /** Return a post visible to the requester. */
  @Get(':id') get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.posts.get(req.auth.subject, id);
  }
  /** Validate changes and update an authorized post. */
  @Patch(':id') update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.posts.update(req.auth.subject, id, parseUpdatePost(body));
  }
  /** Delete an authorized draft post. */
  @Delete(':id') @HttpCode(204) async delete(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.posts.delete(req.auth.subject, id);
  }
}
