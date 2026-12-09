import { PreconditionFailedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, it, vi } from 'vitest';
import { DesignsController } from './designs.controller.js';
import { DesignsService } from './designs.service.js';

describe('design HTTP behavior', () => {
  it('sends ETags, requires If-Match and reports preview as unavailable', async () => {
    const get = vi.fn().mockResolvedValue({ version: 1 });
    const save = vi
      .fn()
      // Match the asynchronous dependency contract. skipcq: JS-0116
      .mockImplementation(async (_subject, _postId, version) => {
        if (version !== 1) throw new PreconditionFailedException();
        return { version: 2 };
      });
    const module = await Test.createTestingModule({
      controllers: [DesignsController],
      providers: [{ provide: DesignsService, useValue: { get, save } }],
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
      await request(app.getHttpServer())
        .get('/posts/post/design')
        .expect(200)
        .expect('ETag', '"1"');
      await request(app.getHttpServer())
        .put('/posts/post/design')
        .send({ width: 10, height: 10, layers: [] })
        .expect(428);
      await request(app.getHttpServer())
        .put('/posts/post/design')
        .set('If-Match', '"0"')
        .send({ width: 10, height: 10, layers: [] })
        .expect(412);
      await request(app.getHttpServer())
        .put('/posts/post/design')
        .set('If-Match', '"1"')
        .send({ width: 10, height: 10, layers: [] })
        .expect(200)
        .expect('ETag', '"2"');
      await request(app.getHttpServer())
        .post('/posts/post/design/preview')
        .send({})
        .expect(501);
    } finally {
      await app.close();
    }
  });
});
