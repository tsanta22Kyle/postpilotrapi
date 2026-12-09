import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { DatabaseService } from '../core/database.service.js';
import { AccountService } from '../account/account.service.js';
import { AccountRepository } from '../account/account.repository.js';
import { BrandsService } from './brands.service.js';
import { BrandsRepository } from './brands.repository.js';

const url = process.env.IDENTITY_TEST_DATABASE_URL;
describe.skipIf(!url)('brands on PostgreSQL', () => {
  it('isolates owners, permits platform moderation, paginates, and archives', async () => {
    const db = new DatabaseService({ getOrThrow: () => url } as never);
    const account = new AccountService(new AccountRepository(db));
    const service = new BrandsService(new BrandsRepository(db));
    const owner = randomUUID(),
      stranger = randomUUID(),
      admin = randomUUID();
    try {
      for (const subject of [owner, stranger, admin])
        await account.receive({
          eventId: randomUUID(),
          version: 1,
          type: 'identity.upsert',
          subject,
          email: `${subject}@example.com`,
        });
      await db.db.orm.public.BusinessUser.where({ subject: admin }).update({
        role: 'ADMIN',
      });
      const first = await service.create(owner, { name: 'First brand' });
      const second = await service.create(owner, { name: 'Second brand' });
      expect(first.role).toBe('OWNER');
      expect((await service.list(stranger, undefined, 20)).data).toEqual([]);
      await expect(service.get(stranger, first.id)).rejects.toThrow(
        'Brand not found',
      );
      await expect(
        service.update(stranger, first.id, { name: 'Intruder' }),
      ).rejects.toThrow('Brand not found');
      expect((await service.get(admin, first.id)).name).toBe('First brand');
      expect(
        (await service.update(admin, first.id, { name: 'Moderated' })).name,
      ).toBe('Moderated');
      const page = await service.list(owner, undefined, 1);
      expect(page.page.hasMore).toBe(true);
      assert.ok(page.page.nextCursor);
      const next = await service.list(owner, page.page.nextCursor, 1);
      expect(new Set([page.data[0].id, next.data[0].id])).toEqual(
        new Set([first.id, second.id]),
      );
      const user = await db.db.orm.public.BusinessUser.where({
        subject: owner,
      }).first();
      assert.ok(user);
      await expect(
        db.db.orm.public.BrandMembership.create({
          brandId: first.id,
          userId: user.id,
          role: 'OWNER',
          revokedAt: null,
        }),
      ).rejects.toThrow();
      const otherUser = await db.db.orm.public.BusinessUser.where({
        subject: stranger,
      }).first();
      assert.ok(otherUser);
      await expect(
        db.db.orm.public.BrandMembership.create({
          brandId: first.id,
          userId: otherUser.id,
          role: 'OWNER',
          revokedAt: null,
        }),
      ).rejects.toThrow();
      await service.archive(admin, first.id);
      await expect(service.get(owner, first.id)).rejects.toThrow(
        'Brand not found',
      );
      expect(
        (await service.list(owner, undefined, 20)).data.map((item) => item.id),
      ).not.toContain(first.id);
      let unlock!: () => void;
      let signalLocked!: () => void;
      const locked = new Promise<void>((resolve) => {
        signalLocked = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      const revoke = db.db.transaction(async (tx) => {
        await tx.orm.public.BusinessUser.where({ subject: owner })
          .forNoKeyUpdate()
          .first();
        signalLocked();
        await gate;
        await tx.orm.public.BusinessUser.where({ subject: owner }).update({
          deleted: true,
        });
      });
      await locked;
      const attempt = service
        .update(owner, second.id, { name: 'Should not succeed' })
        .then(
          () => false,
          () => true,
        );
      unlock();
      await revoke;
      expect(await attempt).toBe(true);
      expect((await service.get(admin, second.id)).name).toBe('Second brand');
    } finally {
      await db.onApplicationShutdown();
    }
  });
});
