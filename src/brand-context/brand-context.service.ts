import { Injectable } from '@nestjs/common';
import { BrandsService } from '../brands/brands.service.js';
import { BrandContextRepository } from './brand-context.repository.js';
import type { ContextInput } from './context-input.js';

/** Manage the business context used to describe an authorized brand. */
@Injectable()
export class BrandContextService {
  constructor(
    private readonly brands: BrandsService,
    private readonly contexts: BrandContextRepository,
  ) {}
  /** Return the saved context or empty defaults for a brand. */
  get(subject: string, brandId: string) {
    return this.brands.withAccess(subject, brandId, async (tx, brand) => {
      const context = await this.contexts.find(tx, brandId);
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
  /** Replace the context after checking access to the brand. */
  replace(subject: string, brandId: string, input: ContextInput) {
    return this.brands.withAccess(subject, brandId, async (tx) => {
      const context = await this.contexts.replace(tx, brandId, input);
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
