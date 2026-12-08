import { Injectable } from '@nestjs/common';
import type { Transaction } from '../brands/brands.service.js';
import type { BrandKitInput } from './brand-kit-input.js';

@Injectable()
export class BrandKitRepository {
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
  find(tx: Transaction, brandId: string) {
    return tx.orm.public.BrandKit.where({ brandId }).first();
  }
  replace(tx: Transaction, brandId: string, input: BrandKitInput) {
    return tx.orm.public.BrandKit.where({ brandId }).upsert({
      create: { brandId, ...input, updatedAt: new Date() },
      update: { ...input, updatedAt: new Date() },
    });
  }
}
