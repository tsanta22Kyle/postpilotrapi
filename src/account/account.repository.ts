import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../core/database.service.js';
import type { IdentityEvent } from './webhook.js';

export type ProfileUpdate = {
  displayName?: string;
  avatarUrl?: string | null;
  locale?: string;
  timezone?: string;
};

/** Persist identity synchronization events and account profiles. */
@Injectable()
export class AccountRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Apply an identity event once while rejecting stale versions. */
  async receive(event: IdentityEvent): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const inserted = await tx.execute(
        tx.raw
          .sql`INSERT INTO "public"."IdentityEvent" ("id") VALUES (${event.eventId}::uuid) ON CONFLICT DO NOTHING`
          .affectedCount()
          .build(),
      );
      if (!inserted.affectedRows) return;
      const email = event.email ?? '';
      const deleted = event.type === 'identity.delete';
      const id = randomUUID();
      const version = BigInt(event.version);
      await tx.execute(
        tx.raw
          .sql`INSERT INTO "public"."BusinessUser" ("id", "subject", "email", "displayName", "deleted", "eventVersion") VALUES (${id}::uuid, ${event.subject}::uuid, ${email}, ${email}, ${deleted}, ${version}) ON CONFLICT ("subject") DO UPDATE SET "email" = CASE WHEN EXCLUDED."deleted" THEN "BusinessUser"."email" ELSE EXCLUDED."email" END, "displayName" = CASE WHEN "BusinessUser"."displayName" = '' AND NOT EXCLUDED."deleted" THEN EXCLUDED."email" ELSE "BusinessUser"."displayName" END, "deleted" = EXCLUDED."deleted", "eventVersion" = EXCLUDED."eventVersion" WHERE "BusinessUser"."eventVersion" < EXCLUDED."eventVersion"`
          .affectedCount()
          .build(),
      );
    });
  }

  /** Find the business account associated with an identity subject. */
  findBySubject(subject: string) {
    return this.database.db.orm.public.BusinessUser.where({ subject }).first();
  }

  /** Update editable fields only for an active account. */
  updateProfile(subject: string, data: ProfileUpdate) {
    return this.database.db.orm.public.BusinessUser.where({
      subject,
      deleted: false,
    }).update(data);
  }
}
