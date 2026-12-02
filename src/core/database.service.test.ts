import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database.service.js';

describe('database provider', () => {
  it('shares one client and closes it when the module shuts down', async () => {
    const module = await Test.createTestingModule({
      providers: [
        DatabaseService,
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 'postgresql://localhost/test' },
        },
      ],
    }).compile();
    const service = module.get(DatabaseService);
    expect(module.get(DatabaseService)).toBe(service);
    const close = vi.spyOn(service.db, 'close');
    await module.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
