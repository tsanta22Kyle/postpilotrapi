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

/** Persist OAuth state, Page selections and brand-scoped social accounts. */
@Injectable()
export class SocialAccountsRepository {
  constructor(private readonly database: DatabaseService) {}
  /** Run repository operations in one database transaction. */
  transaction<T>(run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.db.transaction(run);
  }
  /** Delete expired OAuth states and Page selections. */
  async purgeExpired(now: Date) {
    await this.database.db.orm.public.SocialPageSelection.where((row) =>
      row.expiresAt.lt(now),
    ).deleteAll();
    await this.database.db.orm.public.SocialOAuthState.where((row) =>
      row.expiresAt.lt(now),
    ).deleteAll();
  }
  /** Persist a short-lived OAuth state with its encrypted verifier. */
  createState(tx: Transaction, state: OAuthState) {
    return tx.orm.public.SocialOAuthState.create(state);
  }
  /** Lock an OAuth state before checking and consuming it. */
  lockState(tx: Transaction, stateHash: string) {
    return tx.orm.public.SocialOAuthState.where({ stateHash })
      .forNoKeyUpdate()
      .first();
  }
  /** Mark an OAuth state as used and clear its encrypted verifier. */
  consumeState(tx: Transaction, stateHash: string) {
    return tx.orm.public.SocialOAuthState.where({ stateHash }).update({
      usedAt: new Date(),
      verifierEncrypted: '',
    });
  }
  /** Persist a short-lived Facebook Page selection. */
  createSelection(tx: Transaction, selection: PageSelection) {
    return tx.orm.public.SocialPageSelection.create(selection);
  }
  /** Create or update the provider account for a brand. */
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
  /** Find the subject and brand associated with a selection hash. */
  locateSelection(selectionHash: string) {
    return this.database.db.orm.public.SocialPageSelection.where({
      selectionHash,
    })
      .select('brandId', 'subject')
      .first();
  }
  /** Read an owned Page selection under a shared lock. */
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
  /** Lock an owned Page selection for single-use consumption. */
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
  /** Mark a selection as used and clear its encrypted token. */
  consumeSelection(tx: Transaction, selectionHash: string) {
    return tx.orm.public.SocialPageSelection.where({ selectionHash }).update({
      usedAt: new Date(),
      tokenEncrypted: '',
    });
  }
  /** List connected account records for the specified brand. */
  list(tx: Transaction, brandId: string) {
    return tx.orm.public.SocialAccount.where({ brandId }).all();
  }
  /** Find the brand that owns a social account. */
  findAccountBrandId(id: string) {
    return this.database.db.orm.public.SocialAccount.where({ id })
      .select('brandId')
      .first();
  }
  /** Read a brand account under a shared lock. */
  findAccountForShare(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId })
      .forShare()
      .first();
  }
  /** Disconnect an account locally and clear its stored tokens. */
  disconnect(tx: Transaction, id: string, brandId: string) {
    return tx.orm.public.SocialAccount.where({ id, brandId }).update({
      status: 'DISCONNECTED',
      tokenEncrypted: null,
      refreshEncrypted: null,
      updatedAt: new Date(),
    });
  }
}
