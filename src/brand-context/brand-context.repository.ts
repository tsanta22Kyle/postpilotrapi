import { Injectable } from '@nestjs/common';
import type { Transaction } from '../brands/brands.service.js';
import type { ContextInput } from './context-input.js';

@Injectable()
export class BrandContextRepository {
  find(tx: Transaction, brandId: string) {
    return tx.orm.public.BrandContext.where({ brandId }).first();
  }
  replace(tx: Transaction, brandId: string, input: ContextInput) {
    return tx.orm.public.BrandContext.where({ brandId }).upsert({
      create: { brandId, ...input, updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() },
    });
  }
}
