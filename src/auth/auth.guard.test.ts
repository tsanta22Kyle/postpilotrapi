import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthGuard } from './auth.guard.js';

describe('AuthGuard', () => {
  it('rejects a request without a bearer token', async () => {
    const guard = new AuthGuard(
      { getAllAndOverride: () => false } as never,
      { verify: vi.fn() } as never,
    );
    const context = {
      getHandler: () => null,
      getClass: () => null,
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    };
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
  it('attaches only the verified subject to authenticated requests', async () => {
    const guard = new AuthGuard(
      { getAllAndOverride: () => false } as never,
      { verify: vi.fn().mockResolvedValue('subject') } as never,
    );
    const request = {
      headers: { authorization: 'Bearer token' },
      auth: undefined,
    };
    const context = {
      getHandler: () => null,
      getClass: () => null,
      switchToHttp: () => ({ getRequest: () => request }),
    };
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.auth).toEqual({ subject: 'subject' });
  });
});
