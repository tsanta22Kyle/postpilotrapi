import { describe, expect, it } from 'vitest';
import { createJsonSchemaValidator } from './json-schema-validator.js';
const schema = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    count: { type: 'integer', minimum: 1 },
  },
  required: ['title', 'count'],
  additionalProperties: false,
};
describe('JSON Schema validator', () => {
  it('validates required properties, types, limits and extra properties', () => {
    const validate = createJsonSchemaValidator();
    expect(validate(schema, { title: 'ok', count: 1 })).toBe(true);
    for (const value of [
      { title: 'ok' },
      { title: '', count: 1 },
      { title: 'ok', count: 0 },
      { title: 'ok', count: 1, extra: true },
    ])
      expect(validate(schema, value)).toBe(false);
  });
  it('does not coerce or mutate invalid data', () => {
    const validate = createJsonSchemaValidator();
    const invalidValue = { title: 'ok', count: '1' };
    expect(validate(schema, invalidValue)).toBe(false);
    expect(invalidValue.count).toBe('1');
  });
  it('rejects unknown keywords, invalid schemas and external references', () => {
    const validate = createJsonSchemaValidator();
    for (const s of [
      { type: 'strng' },
      { type: 'string', fake: true },
      { $ref: 'https://evil.example/schema' },
    ])
      expect(() => validate(s, {})).toThrow();
  });
});
