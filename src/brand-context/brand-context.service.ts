import { Injectable } from '@nestjs/common';
import { BrandsService } from '../brands/brands.service.js';
import type { ContextInput } from './context-input.js';

@Injectable()
export class BrandContextService {
  constructor(private readonly brands: BrandsService) {}
  get(subject: string, brandId: string) {
    return this.brands.withAccess(subject, brandId, async (tx, brand) => {
      const context = await tx.orm.public.BrandContext.where({
        brandId,
      }).first();
      if (!context)
        return {
          brandId,
          businessSummary: null,
          products: [],
          services: [],
          audience: [],
          toneOfVoice: [],
          keyMessages: [],
          avoidedTopics: [],
          competitors: [],
          objectives: [],
          sourceNotes: null,
          updatedAt: brand.updatedAt,
        };
      return {
        brandId,
        businessSummary: context.businessSummary,
        products: context.products,
        services: context.services,
        audience: context.audience,
        toneOfVoice: context.toneOfVoice,
        keyMessages: context.keyMessages,
        avoidedTopics: context.avoidedTopics,
        competitors: context.competitors,
        objectives: context.objectives,
        sourceNotes: context.sourceNotes,
        updatedAt: context.updatedAt,
      };
    });
  }
  replace(subject: string, brandId: string, input: ContextInput) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const context = await tx.orm.public.BrandContext.where({
        brandId,
      }).upsert({
        create: { brandId, ...input, updatedAt: new Date() },
        update: { ...input, updatedAt: new Date() },
      });
      return {
        brandId,
        businessSummary: context.businessSummary,
        products: context.products,
        services: context.services,
        audience: context.audience,
        toneOfVoice: context.toneOfVoice,
        keyMessages: context.keyMessages,
        avoidedTopics: context.avoidedTopics,
        competitors: context.competitors,
        objectives: context.objectives,
        sourceNotes: context.sourceNotes,
        updatedAt: context.updatedAt,
      };
    });
  }
}
