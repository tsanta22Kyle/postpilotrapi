import { BadRequestException } from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';
export const GENERATION_SCOPES = [
  'FULL_CONTENT',
  'COPY',
  'DESIGN',
  'IMAGE',
  'ILLUSTRATIONS',
  'TYPOGRAPHY',
  'EFFECTS',
  'LAYOUT',
  'QUALITY_REPAIR',
] as const;
export type GenerationScope = (typeof GENERATION_SCOPES)[number];
export interface GenerationRequest {
  scope: GenerationScope;
  instructions?: string;
  targetLayerId?: string;
  preserveApprovedLayers: boolean;
  candidateCount: number;
  referenceAssetIds: string[];
}
/** Restrict fields and require a supported generation scope. */
function validateGenerationFields(input: Record<string, unknown>): void {
  if (
    Object.keys(input).some(
      (k) =>
        ![
          'scope',
          'instructions',
          'targetLayerId',
          'preserveApprovedLayers',
          'candidateCount',
          'referenceAssetIds',
        ].includes(k),
    ) ||
    typeof input.scope !== 'string' ||
    !GENERATION_SCOPES.includes(input.scope as GenerationScope)
  )
    throw new BadRequestException('Invalid generation request');
}
/** Check the optional target layer identifier. */
function validateTargetLayer(value: unknown): void {
  if (
    value !== undefined &&
    (typeof value !== 'string' || !value || value.length > 255)
  )
    throw new BadRequestException('Invalid generation request');
}

/** Validate optional instructions and the target layer identifier. */
function validateGenerationText(input: Record<string, unknown>): void {
  if (
    input.instructions !== undefined &&
    (typeof input.instructions !== 'string' || input.instructions.length > 4000)
  )
    throw new BadRequestException('Invalid generation request');
  validateTargetLayer(input.targetLayerId);
}
/** Check preservation and candidate count options. */
function validateGenerationOptions(input: Record<string, unknown>): void {
  if (
    (input.preserveApprovedLayers !== undefined &&
      typeof input.preserveApprovedLayers !== 'boolean') ||
    (input.candidateCount !== undefined &&
      (!Number.isInteger(input.candidateCount) ||
        (input.candidateCount as number) < 1 ||
        (input.candidateCount as number) > 4))
  )
    throw new BadRequestException('Invalid generation request');
}
/** Check the bounded list of reference asset identifiers. */
function validateGenerationReferences(input: Record<string, unknown>): void {
  if (
    input.referenceAssetIds !== undefined &&
    (!Array.isArray(input.referenceAssetIds) ||
      input.referenceAssetIds.length > 35 ||
      input.referenceAssetIds.some(
        (id) => typeof id !== 'string' || !isUuid(id),
      ))
  )
    throw new BadRequestException('Invalid generation request');
}
/** Validate a generation request and apply defaults for omitted options. */
export function parseGenerationRequest(value: unknown): GenerationRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Invalid generation request');
  const input = value as Record<string, unknown>;
  validateGenerationFields(input);
  validateGenerationText(input);
  validateGenerationOptions(input);
  validateGenerationReferences(input);
  return {
    scope: input.scope as GenerationScope,
    ...(input.instructions !== undefined
      ? { instructions: input.instructions as string }
      : {}),
    ...(input.targetLayerId !== undefined
      ? { targetLayerId: input.targetLayerId as string }
      : {}),
    preserveApprovedLayers:
      (input.preserveApprovedLayers as boolean | undefined) ?? true,
    candidateCount: (input.candidateCount as number | undefined) ?? 2,
    referenceAssetIds: (input.referenceAssetIds as string[] | undefined) ?? [],
  };
}
