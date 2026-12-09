import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module.js';
import { CoreModule } from '../core/core.module.js';
import { PostsController } from './posts.controller.js';
import { PostsService } from './posts.service.js';
import { PostsRepository } from './posts.repository.js';
/** Wire post persistence and HTTP routes. */
@Module({
  imports: [CoreModule, BrandsModule],
  controllers: [PostsController],
  providers: [PostsService, PostsRepository],
  exports: [PostsService],
})
export class PostsModule {} // skipcq: JS-0327
