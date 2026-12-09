import { describe, it, expect } from 'vitest';
import { parseGenerationRequest } from './generation-input.js';
describe('generation input', () => {
  it('validates all v1 scopes and fills documented defaults', () => {
    for (const scope of [
      'FULL_CONTENT',
      'COPY',
      'DESIGN',
      'IMAGE',
      'ILLUSTRATIONS',
      'TYPOGRAPHY',
      'EFFECTS',
      'LAYOUT',
      'QUALITY_REPAIR',
    ])
      expect(parseGenerationRequest({ scope })).toEqual({
        scope,
        preserveApprovedLayers: true,
        candidateCount: 2,
        referenceAssetIds: [],
      });
  });
  it('rejects invalid scope, invalid settings, and unrecognized properties', () => {
    for (const body of [
      { scope: 'POST' },
      { scope: 'COPY', candidateCount: 0 },
      { scope: 'COPY', preserveApprovedLayers: 'false' },
      { scope: 'COPY', referenceAssetIds: ['bad'] },
      { scope: 'COPY', surprise: true },
      { scope: 'COPY', instructions: 'a'.repeat(4001) },
    ])
      expect(() => parseGenerationRequest(body)).toThrow();
  });
  it('preserves explicit approved-layer settings and rejects invalid target layers', () => {
    expect(
      parseGenerationRequest({
        scope: 'DESIGN',
        preserveApprovedLayers: false,
        targetLayerId: 'layer-1',
        candidateCount: 4,
      }),
    ).toMatchObject({
      preserveApprovedLayers: false,
      targetLayerId: 'layer-1',
      candidateCount: 4,
    });
    expect(() =>
      parseGenerationRequest({ scope: 'DESIGN', targetLayerId: '' }),
    ).toThrow('Invalid generation request');
  });
});
