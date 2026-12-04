import { describe, expect, it } from 'vitest';
import { parseBrandKit } from './brand-kit-input.js';

describe('brand kit input', () => {
  it('validates complete input and defaults omitted optional values', () => {
    expect(parseBrandKit({ colors: [], fonts: [] })).toEqual({
      colors: [],
      fonts: [],
      visualGuidelines: [],
      logoAssetId: null,
    });
    expect(
      parseBrandKit({
        colors: [{ name: 'Accent', hex: '#00FF00', usage: 'ACCENT' }],
        fonts: [{ family: 'Inter', role: 'BODY', weight: 400 }],
      }).fonts,
    ).toHaveLength(1);
  });
  it('rejects invalid colors, fonts, logo IDs and unexpected input', () => {
    for (const value of [
      {},
      { colors: [{ name: 'Bad', hex: '#fff' }], fonts: [] },
      { colors: [], fonts: [{ family: 'Inter', role: 'LOGO' }] },
      { colors: [], fonts: [{ family: 'Inter', role: 'BODY', weight: 99 }] },
      { colors: [], fonts: [], logoAssetId: 'not-a-uuid' },
      { colors: [], fonts: [], visualGuidelines: null },
      { colors: [], fonts: [], brandId: 'client-supplied' },
    ])
      expect(() => parseBrandKit(value)).toThrow();
  });
});
