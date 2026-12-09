import { Injectable } from '@nestjs/common';
import type { Transaction } from '../brands/brands.service.js';
import type { ContextInput } from './context-input.js';

/** Persist brand context within the caller's authorized transaction. */
@Injectable()
export class BrandContextRepository {
  /** Find the context for a brand. */
  find(tx: Transaction, brandId: string) {
    return tx.orm.public.BrandContext.where({ brandId }).first();
  }
  /** Create or replace the context in the current transaction. */
  replace(tx: Transaction, brandId: string, input: ContextInput) {
    return tx.orm.public.BrandContext.where({ brandId }).upsert({
      create: { brandId, ...input, updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() },
    });
  }
}
