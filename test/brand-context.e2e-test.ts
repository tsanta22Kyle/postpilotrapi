import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { BrandContextController } from '../src/brand-context/brand-context.controller.js';
import { BrandContextService } from '../src/brand-context/brand-context.service.js';

describe('brand context HTTP', () => {
  it('validates and replaces the context for the authenticated subject and path brand', async () => {
    const replace = vi
      .fn()
      .mockResolvedValue({ brandId: 'brand', audience: [] });
    const module = await Test.createTestingModule({
      controllers: [BrandContextController],
      providers: [{ provide: BrandContextService, useValue: { replace } }],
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
      .put('/brands/brand/context')
      .send({ audience: [] })
      .expect(400);
    expect(replace).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .put('/brands/brand/context')
      .send({ audience: [], toneOfVoice: [], objectives: [] })
      .expect(200);
    expect(replace).toHaveBeenCalledWith(
      'subject',
      'brand',
      expect.objectContaining({ products: [], audience: [], toneOfVoice: [] }),
    );
    await app.close();
  });
});
