import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, type Dataset } from './dataset.ts';
import { connectorsSchema, mappingsSchema } from './export-schema.ts';
import { buildCsv, buildJsonExports } from './export.ts';

export const EXPORT_FILES = ['connectors.json', 'connectors.csv', 'mappings.json'] as const;
export type ExportFile = (typeof EXPORT_FILES)[number];

const readJson = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

/** The exact bytes of every export. Used by scripts/export.ts and the site endpoints. */
export function buildExports(dataset: Dataset): Record<ExportFile, string> {
  const { version } = readJson('package.json') as { version: string };
  const json = buildJsonExports(dataset, { version });
  return {
    'connectors.json': json['connectors.json'],
    'connectors.csv': buildCsv(dataset),
    'mappings.json': json['mappings.json'],
  };
}

/** Schemas of the exports, by path under schemas/. */
export function buildExportSchemas(): Record<string, string> {
  const family = readJson('schemas/connector-family.schema.json');
  const vocabulary = readJson('schemas/vocabulary.schema.json');
  const text = (schema: unknown) => `${JSON.stringify(schema, null, 2)}\n`;
  return {
    'export/v1/connectors.schema.json': text(connectorsSchema(family)),
    'export/v1/mappings.schema.json': text(mappingsSchema(family, vocabulary)),
  };
}
