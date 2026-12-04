import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { PlanningController } from './planning.controller.js';
import { PlanningService } from './planning.service.js';

describe('planning HTTP', () => {
  it('validates proposals, approves with 200 and does not fake generation', async () => {
    const save = vi.fn().mockResolvedValue({ status: 'DRAFT' }),
      approve = vi.fn().mockResolvedValue({ status: 'APPROVED' });
    const module = await Test.createTestingModule({
      controllers: [PlanningController],
      providers: [{ provide: PlanningService, useValue: { save, approve } }],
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
        .put('/campaigns/campaign/planning')
        .send({})
        .expect(400);
      expect(save).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .put('/campaigns/campaign/planning')
        .send({ items: [] })
        .expect(200);
      await request(app.getHttpServer())
        .post('/campaigns/campaign/planning/approve')
        .expect(200);
      await request(app.getHttpServer())
        .post('/campaigns/campaign/planning')
        .send({})
        .expect(501);
    } finally {
      await app.close();
    }
  });
});
