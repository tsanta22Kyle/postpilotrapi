import { BadRequestException, Injectable } from '@nestjs/common';
import { BrandsService } from '../brands/brands.service.js';
import { BrandKitRepository } from './brand-kit.repository.js';
import type { BrandKitInput } from './brand-kit-input.js';

/** Read and replace visual identity settings for authorized brands. */
@Injectable()
export class BrandKitService {
  constructor(
    private readonly brands: BrandsService,
    private readonly kits: BrandKitRepository,
  ) {}
  /** Return the kit or empty defaults, exposing only an available logo. */
  get(subject: string, brandId: string) {
    return this.brands.withAccess(subject, brandId, async (tx, brand) => {
      const kit = await this.kits.find(tx, brandId);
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
        (await this.kits.findReadyLogo(tx, brandId, kit.logoAssetId));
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
  /** Replace the kit after verifying any logo belongs to the brand and is ready. */
  replace(subject: string, brandId: string, input: BrandKitInput) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      if (
        input.logoAssetId &&
        !(await this.kits.findReadyLogo(tx, brandId, input.logoAssetId))
      )
        throw new BadRequestException('Logo asset unavailable');
      const kit = await this.kits.replace(tx, brandId, input);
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
