import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { PostsController } from './posts.controller.js';
import { PostsService } from './posts.service.js';

describe('posts HTTP', () => {
  it('validates request bodies and returns created and deleted statuses', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'post-id' }),
      remove = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const module = await Test.createTestingModule({
      controllers: [PostsController],
      providers: [
        { provide: PostsService, useValue: { create, delete: remove } },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.use(
      (
        req: { auth?: { subject: string } },
        _res: unknown,
        next: () => void,
      ) => {
        req.auth = { subject: 'subject' };
        next();
      },
    );
    await app.init();
    try {
      await request(app.getHttpServer()).post('/posts').send({}).expect(400);
      expect(create).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .post('/posts')
        .send({
          brandId: 'd3c46860-d740-48a8-bdaf-738fb712d496',
          platforms: ['X'],
          postType: 'TEXT',
          format: 'SQUARE',
          brief: 'A valid post brief',
        })
        .expect(201);
      expect(create).toHaveBeenCalledOnce();
      await request(app.getHttpServer()).delete('/posts/post-id').expect(204);
      expect(remove).toHaveBeenCalledWith('subject', 'post-id');
    } finally {
      await app.close();
    }
  });
});
