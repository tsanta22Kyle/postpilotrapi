import { describe, expect, it, vi } from 'vitest';
import { AccountService } from './account.service.js';

describe('account profile', () => {
  it('returns only the mapped user profile', async () => {
    const first = vi.fn().mockResolvedValue({
      id: 'id',
      subject: 'subject',
      email: 'a@example.com',
      displayName: 'A',
      avatarUrl: null,
      locale: 'fr-FR',
      timezone: 'UTC',
      role: 'USER',
      createdAt: new Date(),
      deleted: false,
      eventVersion: 1n,
    });
    const service = new AccountService({
      db: { orm: { public: { BusinessUser: { where: () => ({ first }) } } } },
    } as never);
    const result = await service.get('subject');
    expect(result.platformRole).toBe('USER');
    expect(result).not.toHaveProperty('subject');
    expect(result).not.toHaveProperty('eventVersion');
  });
  it('rejects attempts to update the platform role', async () => {
    const service = new AccountService({} as never);
    await expect(service.update('subject', { role: 'ADMIN' })).rejects.toThrow(
      'Invalid profile',
    );
  });
  it('rejects invalid timezones before accessing persistence', async () => {
    const service = new AccountService({} as never);
    await expect(
      service.update('subject', { timezone: 'Not/A_Timezone' }),
    ).rejects.toThrow('Invalid timezone');
  });
});
