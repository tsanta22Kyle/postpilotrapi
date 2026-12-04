import { BadRequestException, Injectable } from '@nestjs/common';
import { BrandsService, type Transaction } from '../brands/brands.service.js';
import type { BrandKitInput } from './brand-kit-input.js';

@Injectable()
export class BrandKitService {
  constructor(private readonly brands: BrandsService) {}

  private async logoAvailable(tx: Transaction, brandId: string, id: string) {
    return tx.orm.public.Asset.where({
      id,
      brandId,
      status: 'READY',
      deletedAt: null,
    })
      .forShare()
      .first();
  }
  async get(subject: string, brandId: string) {
    return this.brands.withAccess(subject, brandId, async (tx, brand) => {
      const kit = await tx.orm.public.BrandKit.where({ brandId }).first();
      if (!kit)
        return {
          brandId,
          colors: [],
          fonts: [],
          visualGuidelines: [],
          updatedAt: brand.updatedAt,
        };
      const logo =
        kit.logoAssetId &&
        (await this.logoAvailable(tx, brandId, kit.logoAssetId));
      return {
        brandId,
        ...(logo ? { logoAssetId: logo.id } : {}),
        colors: kit.colors,
        fonts: kit.fonts,
        visualGuidelines: kit.visualGuidelines,
        updatedAt: kit.updatedAt,
      };
    });
  }
  async replace(subject: string, brandId: string, input: BrandKitInput) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      if (
        input.logoAssetId &&
        !(await this.logoAvailable(tx, brandId, input.logoAssetId))
      )
        throw new BadRequestException('Logo asset unavailable');
      const kit = await tx.orm.public.BrandKit.where({ brandId }).upsert({
        create: { brandId, ...input, updatedAt: new Date() },
        update: { ...input, updatedAt: new Date() },
      });
      return {
        brandId,
        ...(kit.logoAssetId ? { logoAssetId: kit.logoAssetId } : {}),
        colors: kit.colors,
        fonts: kit.fonts,
        visualGuidelines: kit.visualGuidelines,
        updatedAt: kit.updatedAt,
      };
    });
  }
}
