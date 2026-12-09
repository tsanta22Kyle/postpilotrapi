import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { AccountRepository, type ProfileUpdate } from './account.repository.js';
import type { IdentityEvent } from './webhook.js';

@Injectable()
export class AccountService {
  constructor(private readonly accounts: AccountRepository) {}

  async receive(event: IdentityEvent): Promise<void> {
    await this.accounts.receive(event);
  }

  async get(subject: string) {
    const user = await this.accounts.findBySubject(subject);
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
        new Intl.DateTimeFormat('en', {
          timeZone: data.timezone,
        }).resolvedOptions();
      } catch {
        throw new BadRequestException('Invalid timezone');
      }
    }
    const updated = await this.accounts.updateProfile(
      subject,
      data as ProfileUpdate,
    );
    if (!updated) throw new NotFoundException('Account not found');
    return this.get(subject);
  }
}
