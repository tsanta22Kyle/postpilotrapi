import { describe, expect, it, vi } from 'vitest';
import { RolesGuard } from './roles.guard.js';

describe('platform role authorization', () => {
  it('rejects a USER from an ADMIN route regardless of client claims', async () => {
    const first = vi.fn().mockResolvedValue({ role: 'USER', deleted: false });
    const guard = new RolesGuard(
      {
        getAllAndOverride: (key: string) =>
          key === 'platformRoles' ? ['ADMIN'] : false,
      } as never,
      {
        db: { orm: { public: { BusinessUser: { where: () => ({ first }) } } } },
      } as never,
    );
    const context = {
      getHandler: () => null,
      getClass: () => null,
      switchToHttp: () => ({
        getRequest: () => ({ auth: { subject: 'user', role: 'ADMIN' } }),
      }),
    };
    await expect(guard.canActivate(context as never)).resolves.toBe(false);
  });
});
