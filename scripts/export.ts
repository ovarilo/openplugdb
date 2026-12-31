// Generates dist-data/ and schemas/export/ from data/, mappings/ and schemas/.
// Usage: bun scripts/export.ts           write the exports
//        bun scripts/export.ts --check   fail if the committed exports are stale
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadDataset, ROOT } from '../src/lib/dataset.ts';
import { buildExports, buildExportSchemas } from '../src/lib/exports-files.ts';

const check = process.argv.includes('--check');

const under = (dir: string, files: Record<string, string>) =>
  Object.entries(files).map(([name, content]) => [`${dir}/${name}`, content] as const);
const files = [
  ...under('dist-data', buildExports(loadDataset())),
  ...under('schemas', buildExportSchemas()),
];
const stale: string[] = [];

for (const [name, content] of files) {
  const path = join(ROOT, name);
  if (check) {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== content) stale.push(name);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
    console.log(`✓ wrote ${name}`);
  }
}

if (stale.length > 0) {
  console.error(
    `✗ stale exports: ${stale.join(', ')}. Run 'bun run export' and commit the result.`,
  );
  process.exit(1);
}
if (check) console.log('✓ dist-data/ and schemas/export/ are up to date with their sources');
