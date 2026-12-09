import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { BrandsController } from '../src/brands/brands.controller.js';
import { BrandsService } from '../src/brands/brands.service.js';

describe('brands HTTP', () => {
  it('validates brand bodies and returns the documented create and archive statuses', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'brand-id', name: 'Brand' });
    const archive = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const module = await Test.createTestingModule({
      controllers: [BrandsController],
      providers: [{ provide: BrandsService, useValue: { create, archive } }],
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
    await request(app.getHttpServer())
      .post('/brands')
      .send({ name: 'x' })
      .expect(400);
    expect(create).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/brands')
      .send({ name: 'Brand' })
      .expect(201);
    expect(create).toHaveBeenCalledWith('subject', {
      name: 'Brand',
      defaultLanguage: 'fr',
    });
    await request(app.getHttpServer()).delete('/brands/brand-id').expect(204);
    expect(archive).toHaveBeenCalledWith('subject', 'brand-id');
    await app.close();
  });
});
