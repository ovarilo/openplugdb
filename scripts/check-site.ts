// Checks the built site as a consumer sees it: every published JSON document
// names a schema that is published too, at that address, and validates against it.
// Usage: bun scripts/check-site.ts   (after 'bun run build')
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/lib/dataset.ts';
import { SITE_URL } from '../src/lib/export.ts';
import { createAjv } from '../src/lib/schema.ts';

const DIST = join(ROOT, 'dist');
const issues: string[] = [];
const ajv = createAjv();
const readJson = (path: string) => JSON.parse(readFileSync(join(DIST, path), 'utf8'));

let schemas = 0;
for (const entry of readdirSync(join(DIST, 'schemas'), { recursive: true, encoding: 'utf8' })) {
  if (!entry.endsWith('.json')) continue;
  const path = `schemas/${entry.split('\\').join('/')}`;
  const schema = readJson(path);
  if (schema.$id !== `${SITE_URL}/${path}`) issues.push(`${path}: published at another $id`);
  ajv.addSchema(schema);
  schemas++;
}

function check(path: string, id: string, document: unknown) {
  if (!existsSync(join(DIST, new URL(id).pathname)))
    return void issues.push(`${path}: schema ${id} is not published`);
  const validate = ajv.getSchema(id);
  if (!validate) return void issues.push(`${path}: schema ${id} cannot be resolved`);
  if (!validate(document))
    issues.push(`${path}: ${ajv.errorsText(validate.errors, { separator: '\n    ' })}`);
}

let documents = 0;
for (const path of ['data/connectors.json', 'data/mappings.json']) {
  const document = readJson(path);
  check(path, document.schema, document);
  documents++;
}
const familySchema = `${readJson('data/connectors.json').schema}#/$defs/family`;
for (const file of readdirSync(join(DIST, 'data/families'))) {
  check(`data/families/${file}`, familySchema, readJson(`data/families/${file}`));
  documents++;
}

if (issues.length > 0) {
  console.error(`✗ ${issues.length} issue(s):\n${issues.map((i) => `  - ${i}`).join('\n')}`);
  process.exit(1);
}
console.log(`✓ ${documents} published documents match the ${schemas} published schemas`);
