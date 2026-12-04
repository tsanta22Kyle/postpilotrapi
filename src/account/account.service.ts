import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../core/database.service.js';
import type { IdentityEvent } from './webhook.js';

@Injectable()
export class AccountService {
  constructor(private readonly database: DatabaseService) {}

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

  async get(subject: string) {
    const user = await this.database.db.orm.public.BusinessUser.where({
      subject,
    }).first();
    if (!user || user.deleted) throw new NotFoundException('Account not found');
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      locale: user.locale,
      timezone: user.timezone,
      platformRole: user.role,
      createdAt: user.createdAt,
    };
  }

  async update(subject: string, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new BadRequestException('Invalid profile');
    const data = input as Record<string, unknown>;
    const keys = Object.keys(data);
    if (
      !keys.length ||
      keys.some(
        (k) => !['displayName', 'avatarUrl', 'locale', 'timezone'].includes(k),
      )
    )
      throw new BadRequestException('Invalid profile');
    if (
      data.displayName !== undefined &&
      (typeof data.displayName !== 'string' ||
        !data.displayName.trim() ||
        data.displayName.length > 100)
    )
      throw new BadRequestException('Invalid displayName');
    if (data.avatarUrl !== undefined && data.avatarUrl !== null) {
      try {
        if (
          typeof data.avatarUrl !== 'string' ||
          !['http:', 'https:'].includes(new URL(data.avatarUrl).protocol)
        )
          throw new Error();
      } catch {
        throw new BadRequestException('Invalid avatarUrl');
      }
    }
    for (const key of ['locale', 'timezone'])
      if (
        data[key] !== undefined &&
        (typeof data[key] !== 'string' ||
          !data[key].trim() ||
          data[key].length > 100)
      )
        throw new BadRequestException('Invalid profile');
    if (typeof data.timezone === 'string') {
      try {
        new Intl.DateTimeFormat('en', { timeZone: data.timezone });
      } catch {
        throw new BadRequestException('Invalid timezone');
      }
    }
    const updated = await this.database.db.orm.public.BusinessUser.where({
      subject,
      deleted: false,
    }).update(
      data as {
        displayName?: string;
        avatarUrl?: string | null;
        locale?: string;
        timezone?: string;
      },
    );
    if (!updated) throw new NotFoundException('Account not found');
    return this.get(subject);
  }
}
