import { Ajv } from 'ajv';
import type { OutputValidator } from './ai-provider.js';
/** Schemas are trusted application-owned contracts, never end-user input. No remote schema fetching is configured. */
export function createJsonSchemaValidator(): OutputValidator {
  const ajv = new Ajv({
    strict: true,
    allErrors: false,
    coerceTypes: false,
    useDefaults: false,
    removeAdditional: false,
    validateFormats: true,
  });
  const cache = new WeakMap<
    Record<string, unknown>,
    ReturnType<typeof ajv.compile>
  >();
  const compile = (schema: Record<string, unknown>) => {
    let fn = cache.get(schema);
    if (!fn) {
      fn = ajv.compile(schema);
      if ('$async' in fn && fn.$async === true)
        throw new Error('Async schemas are not supported');
      cache.set(schema, fn);
    }
    return fn;
  };
  const validate: OutputValidator = (schema, value) =>
    Boolean(compile(schema)(value));
  validate.prepare = (schema) => {
    compile(schema);
  };
  return validate;
}
