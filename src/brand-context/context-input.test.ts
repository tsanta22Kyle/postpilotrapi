import { describe, expect, it } from 'vitest';
import { parseContext } from './context-input.js';

describe('brand context validation', () => {
  it('requires the core arrays and gives optional arrays stable defaults', () => {
    expect(
      parseContext({ audience: [], toneOfVoice: [], objectives: [] }),
    ).toMatchObject({
      products: [],
      services: [],
      keyMessages: [],
      sourceNotes: null,
    });
    expect(() => parseContext({ audience: [] })).toThrow();
    expect(() =>
      parseContext({ audience: [], toneOfVoice: ['ok', 1], objectives: [] }),
    ).toThrow();
    expect(() =>
      parseContext({
        audience: [],
        toneOfVoice: [],
        objectives: [],
        brandId: 'other',
      }),
    ).toThrow();
  });
});
