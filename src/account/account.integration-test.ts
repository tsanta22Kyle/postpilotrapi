import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../core/database.service.js';
import { AccountService } from './account.service.js';
import { AccountRepository } from './account.repository.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('identity persistence on PostgreSQL', () => {
  it('handles duplicates, out-of-order events and deletion before creation', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const service = new AccountService(new AccountRepository(db));
    const subject = randomUUID();
    const deleted = {
      eventId: randomUUID(),
      subject,
      version: 2,
      type: 'identity.delete' as const,
    };
    const older = {
      eventId: randomUUID(),
      subject,
      version: 1,
      type: 'identity.upsert' as const,
      email: 'old@example.com',
    };
    const restored = {
      eventId: randomUUID(),
      subject,
      version: 3,
      type: 'identity.upsert' as const,
      email: 'new@example.com',
    };
    try {
      await Promise.all([
        service.receive(deleted),
        service.receive(deleted),
        service.receive(older),
      ]);
      await expect(service.get(subject)).rejects.toThrow('Account not found');
      await service.receive(restored);
      await service.receive(older);
      expect(await service.get(subject)).toMatchObject({
        email: 'new@example.com',
        displayName: 'new@example.com',
        platformRole: 'USER',
      });
      await expect(
        service.update(subject, { role: 'ADMIN' }),
      ).rejects.toThrow();
      expect(
        await service.update(subject, { displayName: 'New name' }),
      ).toMatchObject({ displayName: 'New name' });
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
