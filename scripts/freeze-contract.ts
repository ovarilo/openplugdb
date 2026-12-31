// Saves the current export schemas and a small sample of the exports as the reference of a contract
// version. tests/contract.test.ts then checks compatibility with it, in both directions.
// Usage: bun scripts/freeze-contract.ts           for a new schemaVersion
//        bun scripts/freeze-contract.ts --force   replace it, only while it is unreleased
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDataset, ROOT } from '../src/lib/dataset.ts';
import { SCHEMA_VERSION } from '../src/lib/export.ts';
import { buildExports, buildExportSchemas } from '../src/lib/exports-files.ts';

const dir = join(ROOT, 'tests', 'contract', `v${SCHEMA_VERSION}`);
if (existsSync(dir) && !process.argv.includes('--force')) {
  console.error(`✗ ${dir} exists: raise SCHEMA_VERSION, or use --force if it was never released`);
  process.exit(1);
}

const FAMILIES = ['ccs-combo-2', 'cee-7-schuko', 'jis-c-8303', 'nema-1-15', 'sae-j1773'];
const files = buildExports(loadDataset());
const connectors = JSON.parse(files['connectors.json']);
const mappings = JSON.parse(files['mappings.json']);
connectors.families = connectors.families.filter((f: { id: string }) => FAMILIES.includes(f.id));
for (const system of mappings.systems) {
  // The first value of each kind: with candidates, combined, deprecated, without a family.
  const kinds = new Map<string, unknown>();
  for (const v of system.values) {
    const kind = `${v.candidates.length > 0} ${v.composite} ${v.deprecated} ${v.unmapped?.reason}`;
    if (!kinds.has(kind)) kinds.set(kind, { ...v, candidates: v.candidates.slice(0, 2) });
  }
  system.values = [...kinds.values()];
}

mkdirSync(dir, { recursive: true });
const write = (name: string, text: string) => writeFileSync(join(dir, name), text, 'utf8');
write('connectors.json', `${JSON.stringify(connectors, null, 2)}\n`);
write('mappings.json', `${JSON.stringify(mappings, null, 2)}\n`);
for (const [path, text] of Object.entries(buildExportSchemas()))
  write(path.split('/').at(-1)!, text);
console.log(`✓ froze tests/contract/v${SCHEMA_VERSION}`);
