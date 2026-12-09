import { describe, expect, it } from 'vitest';
import { parseBrandInput, parsePagination } from './brand-input.js';

describe('brand input', () => {
  it('validates the name and applies the default language', () => {
    expect(parseBrandInput({ name: 'PostPilot' }, true)).toMatchObject({
      name: 'PostPilot',
      defaultLanguage: 'fr',
    });
    expect(() => parseBrandInput({ name: ' ' }, true)).toThrow();
    expect(() => parseBrandInput({ name: 'x' }, true)).toThrow();
    expect(() =>
      parseBrandInput(
        { name: 'Brand', websiteUrl: 'javascript:alert(1)' }, // skipcq: JS-0087
        true,
      ),
    ).toThrow();
  });
  it('rejects role injection and malformed pagination', () => {
    expect(() => parseBrandInput({ role: 'OWNER' }, false)).toThrow();
    expect(() => parsePagination('bad', '20')).toThrow();
    expect(() => parsePagination(undefined, '101')).toThrow();
    expect(parsePagination(undefined, undefined)).toEqual({
      // skipcq: JS-W1042
      limit: 20,
      cursor: undefined,
    });
  });
  it('allows clearing optional fields only during updates', () => {
    expect(
      parseBrandInput({ description: null, websiteUrl: null }, false),
    ).toEqual({ description: null, websiteUrl: null });
    expect(() =>
      parseBrandInput({ name: 'Brand', description: null }, true),
    ).toThrow('Invalid description');
  });
});
