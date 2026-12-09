import { Injectable } from '@nestjs/common';
import type { Transaction } from '../brands/brands.service.js';
import type { BrandKitInput } from './brand-kit-input.js';

/** Persist brand kits within the caller's authorized transaction. */
@Injectable()
export class BrandKitRepository {
  /** Lock a ready logo belonging to the requested brand. */
  findReadyLogo(tx: Transaction, brandId: string, id: string) {
    return tx.orm.public.Asset.where({
      id,
      brandId,
      status: 'READY',
      deletedAt: null,
    })
      .forShare()
      .first();
  }
  /** Find the kit for a brand. */
  find(tx: Transaction, brandId: string) {
    return tx.orm.public.BrandKit.where({ brandId }).first();
  }
  /** Create or replace the kit in the current transaction. */
  replace(tx: Transaction, brandId: string, input: BrandKitInput) {
    return tx.orm.public.BrandKit.where({ brandId }).upsert({
      create: { brandId, ...input, updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() },
    });
  }
}
