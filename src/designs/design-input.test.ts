import { describe, expect, it } from 'vitest';
import { parseDesignInput, parseIfMatch } from './design-input.js';

const layer = {
  id: 'title',
  type: 'TEXT',
  name: 'Title',
  visible: true,
  locked: false,
  zIndex: 0,
  properties: { text: 'Hello' },
};
describe('design document input', () => {
  it('validates dimensions, ETags and a valid text layer', () => {
    expect(
      parseDesignInput({ width: 1080, height: 1080, layers: [layer] }),
    ).toMatchObject({ width: 1080, height: 1080, layers: [layer] });
    expect(parseIfMatch('"0"')).toBe(0);
    expect(parseIfMatch('"123"')).toBe(123);
    expect(() => parseIfMatch(undefined)).toThrow(); // skipcq: JS-W1042
    expect(() => parseIfMatch('*')).toThrow();
  });
  it('rejects duplicate IDs, duplicate order, invalid layers and bounds', () => {
    for (const input of [
      { width: 0, height: 1080, layers: [] },
      { width: 1080, height: 1080, layers: [layer, layer] },
      {
        width: 1080,
        height: 1080,
        layers: [{ ...layer, type: 'TEXT', properties: {} }],
      },
      { width: 1080, height: 1080, layers: [{ ...layer, type: 'IMAGE' }] },
      { width: 1080, height: 1080, layers: [{ ...layer, type: 'UNKNOWN' }] },
    ])
      expect(() => parseDesignInput(input)).toThrow();
  });
});
