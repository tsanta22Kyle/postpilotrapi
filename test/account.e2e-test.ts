import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import express from 'express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { vi } from 'vitest';
import { AccountController } from '../src/account/account.controller.js';
import { AccountService } from '../src/account/account.service.js';
import { AppModule } from '../src/app.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { DatabaseService } from '../src/core/database.service.js';

describe('identity webhook HTTP', () => {
  it('protects /me with the real application guards and rejects a deleted account', async () => {
    let active = true;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthService)
      // Match the asynchronous dependency contract. skipcq: JS-0116
      .useValue({ verify: async () => 'd3c46860-d740-48a8-bdaf-738fb712d497' })
      .overrideProvider(DatabaseService)
      .useValue({
        db: {
          orm: {
            public: {
              BusinessUser: {
                where: () => ({
                  // Match the asynchronous dependency contract. skipcq: JS-0116
                  first: async () => (active ? { role: 'USER' } : null),
                }),
              },
            },
          },
        },
        onApplicationShutdown: () => Promise.resolve(),
      })
      .overrideProvider(AccountService)
      .useValue({ get: () => Promise.resolve({ email: 'user@example.com' }) })
      .compile();
    const app = module.createNestApplication();
    await app.init();
    await request(app.getHttpServer()).get('/me').expect(401);
    await request(app.getHttpServer())
      .get('/me')
      .set('Authorization', 'Bearer test')
      .expect(200);
    active = false;
    await request(app.getHttpServer())
      .get('/me')
      .set('Authorization', 'Bearer test')
      .expect(403);
    await app.close();
  });
  it('rejects a modified body and acknowledges a valid signed event only after persistence', async () => {
    const receive = vi.fn().mockResolvedValue(undefined); // skipcq: JS-W1042
    const module = await Test.createTestingModule({
      controllers: [AccountController],
      providers: [
        { provide: AccountService, useValue: { receive } },
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 'test-secret-with-at-least-32-bytes' },
        },
      ],
    }).compile();
    const app = module.createNestApplication({ bodyParser: false });
    app.use('/webhooks/supabase', express.raw({ type: 'application/json' }));
    await app.init();
    const body = JSON.stringify({
      eventId: 'd3c46860-d740-48a8-bdaf-738fb712d496',
      version: 1,
      type: 'identity.upsert',
      subject: 'd3c46860-d740-48a8-bdaf-738fb712d497',
      email: 'user@example.com',
    });
    const signature = createHmac('sha256', 'test-secret-with-at-least-32-bytes')
      .update(body)
      .digest('hex');
    await request(app.getHttpServer())
      .post('/webhooks/supabase')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature)
      .send(`${body} `)
      .expect(401);
    expect(receive).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/webhooks/supabase')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', signature)
      .send(body)
      .expect(204);
    expect(receive).toHaveBeenCalledOnce();
    await app.close();
  });
});
