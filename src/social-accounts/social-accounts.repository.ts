import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../core/database.service.js';
import type { Transaction } from '../brands/brands.repository.js';

type OAuthState = {
  stateHash: string;
  brandId: string;
  subject: string;
  platform: string;
  redirectUri: string;
  verifierEncrypted: string;
  expiresAt: Date;
  usedAt: null;
};
type PageSelection = {
  selectionHash: string;
  brandId: string;
  subject: string;
  tokenEncrypted: string;
  permissions: string[];
  expiresAt: Date;
  usedAt: null;
};
type SocialAccountData = {
  displayName: string;
  accountHandle: string | null;
  avatarUrl: string | null;
  status: string;
  permissions: string[];
  tokenEncrypted: string;
  refreshEncrypted: string | null;
  expiresAt: Date | null;
  updatedAt: Date;
};

@Injectable()
export class SocialAccountsRepository {
  constructor(private readonly database: DatabaseService) {}
  transaction<T>(run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.db.transaction(run);
  }
  async purgeExpired(now: Date) {
    await this.database.db.orm.public.SocialPageSelection.where((row) =>
      row.expiresAt.lt(now),
    ).deleteAll();
    await this.database.db.orm.public.SocialOAuthState.where((row) =>
      row.expiresAt.lt(now),
    ).deleteAll();
  }
  createState(tx: Transaction, state: OAuthState) {
    return tx.orm.public.SocialOAuthState.create(state);
  }
  lockState(tx: Transaction, stateHash: string) {
    return tx.orm.public.SocialOAuthState.where({ stateHash })
      .forNoKeyUpdate()
      .first();
  }
  consumeState(tx: Transaction, stateHash: string) {
    return tx.orm.public.SocialOAuthState.where({ stateHash }).update({
      usedAt: new Date(),
      verifierEncrypted: '',
    });
  }
  createSelection(tx: Transaction, selection: PageSelection) {
    return tx.orm.public.SocialPageSelection.create(selection);
  }
  upsertAccount(
    tx: Transaction,
    brandId: string,
    platform: string,
    providerAccountId: string,
    data: SocialAccountData,
  ) {
    return tx.orm.public.SocialAccount.where({
      brandId,
      platform,
      providerAccountId,
    }).upsert({
      create: { brandId, platform, providerAccountId, ...data },
      update: data,
    });
  }
  locateSelection(selectionHash: string) {
    return this.database.db.orm.public.SocialPageSelection.where({
      selectionHash,
    })
      .select('brandId', 'subject')
      .first();
  }
  findSelection(
    tx: Transaction,
    selectionHash: string,
    subject: string,
    brandId: string,
  ) {
    return tx.orm.public.SocialPageSelection.where({
      selectionHash,
      subject,
      brandId,
    })
      .forShare()
      .first();
  }
  lockSelection(
    tx: Transaction,
    selectionHash: string,
    subject: string,
    brandId: string,
  ) {
    return tx.orm.public.SocialPageSelection.where({
      selectionHash,
      subject,
      brandId,
    })
      .forNoKeyUpdate()
      .first();
  }
  consumeSelection(tx: Transaction, selectionHash: string) {
    return tx.orm.public.SocialPageSelection.where({ selectionHash }).update({
      usedAt: new Date(),
      tokenEncrypted: '',
    });
  }
  list(tx: Transaction, brandId: string) {
    return tx.orm.public.SocialAccount.where({ brandId }).all();
  }
  findAccountBrandId(id: string) {
    return this.database.db.orm.public.SocialAccount.where({ id })
      .select('brandId')
      .first();
  }
  findAccountForShare(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId })
      .forShare()
      .first();
  }
  disconnect(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId }).update({
      status: 'DISCONNECTED',
      tokenEncrypted: null,
      refreshEncrypted: null,
      updatedAt: new Date(),
    });
  }
}
