import { createHash } from 'node:crypto';
import { matingIndex, variantKey, type Dataset } from './dataset.ts';
import { mappingIndex, type DirectedMapping, type IndexedSystem } from './mappings.ts';
import {
  MAPPING_SYSTEMS,
  type ConnectorFamily,
  type ElectricalProfile,
  type MappingSystem,
  type Quantity,
  type Standard,
  type Variant,
  type VariantRef,
} from './model.ts';

export interface ExportMeta {
  version: string;
}

export const DATA_LICENSE = 'CC0-1.0';
/** Public address of the site, used in the schema identifiers. */
export const SITE_URL = 'https://openplugdb.org';
/** Version of the JSON contract, independent from the data. Policy: docs/exports.md. */
export const SCHEMA_VERSION = '1.0.0';
export const EXPORT_SCHEMAS = {
  connectors: `${SITE_URL}/schemas/export/v1/connectors.schema.json`,
  mappings: `${SITE_URL}/schemas/export/v1/mappings.schema.json`,
} as const;

/** Value written in the CSV for a documented-but-unknown value (JSON null). */
export const UNKNOWN = 'unknown';
/** Separator for multiple values inside one CSV cell. */
export const MULTI = '|';

export type ExportedFamily = Omit<ConnectorFamily, '$schema' | 'variants' | 'mappings'> & {
  variants: (Variant & { matedBy: VariantRef[] })[];
  mappings: Record<MappingSystem, DirectedMapping[]>;
};

/** Mapping entries of a family with their reading and writing rules. */
function directedMappings(
  family: ConnectorFamily,
  index: IndexedSystem[],
): Record<MappingSystem, DirectedMapping[]> {
  const directed = (system: MappingSystem): DirectedMapping[] => {
    const values = index.find((s) => s.system === system)?.values ?? [];
    return family.mappings[system].map((entry) => {
      const value = values.find((v) => v.value === entry.value);
      // Same order as the entries of the family that hold this value.
      const position = family.mappings[system]
        .filter((m) => m.value === entry.value)
        .indexOf(entry);
      const own = value!.candidates.filter((c) => c.family === family.id)[position]!;
      const { family: _family, ...mapping } = own;
      return { value: entry.value, ...mapping };
    });
  };
  return Object.fromEntries(MAPPING_SYSTEMS.map((s) => [s, directed(s)])) as Record<
    MappingSystem,
    DirectedMapping[]
  >;
}

/**
 * The source families, sorted by id, without the editor-only `$schema` key, and with the derived
 * fields: reverse matings (`matedBy`) and mapping directions (`inbound`, `outbound`).
 */
export function exportFamilies(dataset: Dataset): ExportedFamily[] {
  const families = dataset.families.map((l) => l.family);
  const declared = new Set(
    families.flatMap((f) =>
      f.variants.flatMap((v) => v.matesWith.map((r) => `${f.id}/${v.id}->${variantKey(r)}`)),
    ),
  );
  const matings = matingIndex(families);
  const index = mappingIndex(dataset);
  return families.map(({ $schema, ...family }) => ({
    ...family,
    variants: family.variants.map((v) => {
      const self = `${family.id}/${v.id}`;
      const matedBy = (matings.get(self) ?? []).filter(
        (r) => !declared.has(`${self}->${variantKey(r)}`),
      );
      return { ...v, matedBy };
    }),
    mappings: directedMappings({ $schema, ...family }, index),
  }));
}

export type JsonExport = 'connectors.json' | 'mappings.json';

/**
 * The two JSON files, from the same sources and with the same `datasetRevision`:
 * connectors.json holds every exported family, mappings.json every external value with its candidate
 * families (docs/data-model.md). No timestamp, so the same sources always give the same bytes.
 */
export function buildJsonExports(dataset: Dataset, meta: ExportMeta): Record<JsonExport, string> {
  const families = exportFamilies(dataset);
  const systems = mappingIndex(dataset).map((vocabulary) => {
    const { $schema: _schema, ...system } = vocabulary as typeof vocabulary & { $schema?: string };
    return system;
  });
  const revision = createHash('sha256')
    .update(JSON.stringify([families, systems]))
    .digest('hex');
  const toJson = (schema: string, content: object) => {
    const header = {
      name: 'OpenPlugDB',
      schemaVersion: SCHEMA_VERSION,
      datasetVersion: meta.version,
      datasetRevision: revision,
      license: DATA_LICENSE,
      schema,
    };
    return `${JSON.stringify({ ...header, ...content }, null, 2)}\n`;
  };
  return {
    'connectors.json': toJson(EXPORT_SCHEMAS.connectors, { families }),
    'mappings.json': toJson(EXPORT_SCHEMAS.mappings, { systems }),
  };
}

/** connectors.json alone. */
export const buildJson = (dataset: Dataset, meta: ExportMeta): string =>
  buildJsonExports(dataset, meta)['connectors.json'];

export const CSV_COLUMNS = [
  'family_id',
  'family_name',
  'category',
  'subcategory',
  'status',
  'aliases',
  'standards',
  'regions',
  'countries',
  'variant_id',
  'variant_name',
  'role',
  'contact_gender',
  'contacts',
  'mates_with',
  'mates_physical_only',
  'profile_id',
  'profile_name',
  'current_type',
  'supply',
  'phases',
  'neutral',
  'protective_earth',
  'voltage_qualifier',
  'voltage_v',
  'voltage_reference',
  'current_qualifier',
  'current_a',
  'frequency_hz',
  'max_power_kw',
  'cooling',
  'jurisdiction',
  'rating_standard',
  'confidence',
  'ocpi_2_1_1',
  'ocpi_2_2_1',
  'ocpi_2_3_0',
  'openchargemap',
  'openstreetmap',
  'datex2_3',
  'datex2_afir_3_7',
  'oicp_2_3',
  'emip_0_7_4',
  'emip_0_7_4_footprint',
  'ocpp_2_0_1',
  'ocpp_2_1',
  'irve_2_3_0',
  'afdc',
  'nobil',
  'google_places',
  'tomtom',
  'here',
  'verification_status',
  'last_verified',
] as const;

type Cell = string | number | boolean | null | undefined;

/** RFC 4180 cell. Formula-like prefixes are neutralised for spreadsheets. */
export function csvCell(value: Cell): string {
  if (value === undefined) return '';
  if (value === null) return UNKNOWN;
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const standardLabel = (s: Standard) =>
  s.edition ? `${s.designation} / ${s.edition}` : s.designation;

const join = (values: string[] | null | undefined): Cell =>
  values === null ? null : values === undefined ? undefined : values.join(MULTI);

/** "230", "200..250"; null stays null (unknown). */
function quantity(q: Quantity | null | undefined): Cell {
  if (q === undefined) return undefined;
  if (q === null) return null;
  return q.qualifier === 'range' ? `${q.min}..${q.max}` : q.value;
}

function mappingCell(family: ConnectorFamily, system: MappingSystem, variant: Variant): Cell {
  return family.mappings[system]
    .filter((m) => !m.variants || m.variants.includes(variant.id))
    .map((m) => m.value)
    .join(MULTI);
}

const PROFILE_COLUMN_COUNT =
  CSV_COLUMNS.indexOf('confidence') - CSV_COLUMNS.indexOf('profile_id') + 1;

function profileCells(family: ConnectorFamily, p: ElectricalProfile | undefined): Cell[] {
  if (!p) return Array.from({ length: PROFILE_COLUMN_COUNT }, () => undefined);
  const standard = family.standards.find((s) => s.id === p.standardRef);
  return [
    p.id,
    p.name,
    p.currentType,
    p.supply,
    p.phases,
    p.neutral,
    p.protectiveEarth,
    p.voltage === null ? null : p.voltage.qualifier,
    quantity(p.voltage),
    p.voltage === null ? null : p.voltage.reference,
    p.current === null ? null : p.current.qualifier,
    quantity(p.current),
    p.frequencyHz === undefined ? undefined : join(p.frequencyHz?.map(String) ?? null),
    p.maxPowerKw === null ? undefined : p.maxPowerKw.value,
    p.cooling,
    p.jurisdiction ?? undefined,
    standard ? standardLabel(standard) : null,
    p.confidence,
  ];
}

/**
 * connectors.csv: one row per (variant, electrical profile); a variant without
 * profile gets one row with empty profile columns. See docs/exports.md.
 */
export function buildCsv(dataset: Dataset): string {
  const families = dataset.families.map((l) => l.family);
  const matings = matingIndex(families);
  const lines = [CSV_COLUMNS.join(',')];

  for (const f of families) {
    const standards = f.standards.map(standardLabel);
    for (const v of f.variants) {
      const mates = matings.get(`${f.id}/${v.id}`) ?? [];
      const profiles = v.electricalProfiles.map((id) =>
        f.electricalProfiles.find((p) => p.id === id),
      );
      for (const p of profiles.length > 0 ? profiles : [undefined]) {
        const cells: Cell[] = [
          f.id,
          f.name,
          f.category,
          f.subcategory,
          f.status,
          join(f.aliases),
          join(standards),
          join(f.regions),
          join(f.countries),
          v.id,
          v.name,
          v.role,
          v.contactGender,
          join(v.contacts?.map((c) => c.id) ?? null),
          join(mates.map(variantKey)),
          join(mates.filter((m) => m.compatibility === 'physical_only').map(variantKey)),
          ...profileCells(f, p),
          mappingCell(f, 'ocpi-2.1.1', v),
          mappingCell(f, 'ocpi-2.2.1', v),
          mappingCell(f, 'ocpi-2.3.0', v),
          mappingCell(f, 'openchargemap', v),
          mappingCell(f, 'openstreetmap', v),
          mappingCell(f, 'datex2-3', v),
          mappingCell(f, 'datex2-afir-3.7', v),
          mappingCell(f, 'oicp-2.3', v),
          mappingCell(f, 'emip-0.7.4', v),
          mappingCell(f, 'emip-0.7.4-footprint', v),
          mappingCell(f, 'ocpp-2.0.1', v),
          mappingCell(f, 'ocpp-2.1', v),
          mappingCell(f, 'irve-2.3.0', v),
          mappingCell(f, 'afdc', v),
          mappingCell(f, 'nobil', v),
          mappingCell(f, 'google-places', v),
          mappingCell(f, 'tomtom', v),
          mappingCell(f, 'here', v),
          f.verification.status,
          f.verification.lastVerified,
        ];
        lines.push(cells.map(csvCell).join(','));
      }
    }
  }
  return `${lines.join('\n')}\n`;
}
