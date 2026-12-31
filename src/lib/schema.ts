import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

/**
 * Validator for the schemas of schemas/. Strict mode is on, except strictRequired:
 * they use `required` inside `not` to forbid not-applicable keys.
 */
export function createAjv(): Ajv2020 {
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
    strictRequired: false,
    allowUnionTypes: true,
  });
  addFormats(ajv);
  return ajv;
}

/** Compiles a schema from schemas/. */
export function compileSchema(root: string, name: string): ValidateFunction {
  return createAjv().compile(
    JSON.parse(readFileSync(join(root, 'schemas', name), 'utf8')) as object,
  );
}
