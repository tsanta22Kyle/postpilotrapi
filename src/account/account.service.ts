import { Injectable, NotFoundException } from '@nestjs/common';
import { AccountRepository } from './account.repository.js';
import { parseProfileUpdate } from './profile-input.js';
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
    const profile = parseProfileUpdate(input);
    const updated = await this.accounts.updateProfile(subject, profile);
    if (!updated) throw new NotFoundException('Account not found');
    return this.get(subject);
  }
}
