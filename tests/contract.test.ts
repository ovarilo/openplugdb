import { describe, expect, it } from 'vite-plus/test';
import { readdirSync, readFileSync } from 'node:fs';
import { ocpiToOcpp, type OcpiConnector } from '../examples/ocpi-to-ocpp.ts';
import { ocppToOcpi, type OcppConnector } from '../examples/ocpp-to-ocpi.ts';
import { connectorsSchema } from '../src/lib/export-schema.ts';
import { loadDataset } from '../src/lib/dataset.ts';
import { buildExports, buildExportSchemas } from '../src/lib/exports-files.ts';
import { readValue, type IndexedSystem } from '../src/lib/mappings.ts';
import { MAPPING_SYSTEMS } from '../src/lib/model.ts';
import { createAjv } from '../src/lib/schema.ts';

// What a consumer of the published JSON relies on. A failure here is a change of the
// contract: apply the versioning policy of docs/exports.md before adapting the test.
const source = loadDataset();
const files = buildExports(source);
const connectors = JSON.parse(files['connectors.json']);
const mappings = JSON.parse(files['mappings.json']);
const schemas = buildExportSchemas();

describe('versioned documents', () => {
  it.each([
    ['connectors', connectors],
    ['mappings', mappings],
  ])('%s.json gives its versions and matches the schema it names', (name, document) => {
    expect(document).toMatchObject({
      name: 'OpenPlugDB',
      schemaVersion: '1.0.0',
      license: 'CC0-1.0',
      schema: `https://openplugdb.org/schemas/export/v1/${name}.schema.json`,
    });
    const schema = JSON.parse(schemas[`export/v1/${name}.schema.json`]!);
    expect(schema.$id).toBe(document.schema);
    const validate = createAjv().compile(schema);
    validate(document);
    expect(validate.errors ?? []).toEqual([]);

    // A later 1.x can add keys; another major version cannot pass for this one.
    expect(validate({ ...document, schemaVersion: '1.4.0', added: true })).toBe(true);
    expect(validate({ ...document, schemaVersion: '2.0.0' })).toBe(false);
  });

  // Keys can be added in 1.x, never removed nor made optional.
  it.each([
    [
      'connectors',
      'family',
      'id name aliases category subcategory description status regions countries standards relations variants electricalProfiles mappings sources verification',
    ],
    [
      'connectors',
      'variant',
      'id name role contactGender contacts keying mechanicalNotes electricalProfiles matesWith visuals matedBy',
    ],
    [
      'connectors',
      'electricalProfile',
      'id name currentType supply neutral protectiveEarth voltage current maxPowerKw conditions contactFunctions standardRef jurisdiction sourceRefs confidence',
    ],
    ['connectors', 'source', 'id title publisher type url accessed'],
    ['mappings', 'system', 'system name vocabulary source licenseNote values'],
    ['mappings', 'value', 'value listed candidates'],
    ['mappings', 'candidate', 'family match inbound outbound'],
  ])('%s.json keeps the required keys of a %s', (name, def, keys) => {
    const schema = JSON.parse(schemas[`export/v1/${name}.schema.json`]!);
    expect(schema.$defs[def].required).toEqual(expect.arrayContaining(keys.split(' ')));
  });

  it('requires the direction of every mapping of connectors.json', () => {
    const { mappingList } = JSON.parse(schemas['export/v1/connectors.schema.json']!).$defs;
    expect(mappingList.items.required).toEqual(['value', 'match', 'inbound', 'outbound']);
  });
});

/** Every enumeration that a minor version may extend, given a value that does not exist yet. */
function withNewValues(node: unknown, schema: Schema, root: Schema): unknown {
  const target = schema.$ref ? (root.$defs![schema.$ref.split('/').at(-1)!] as Schema) : schema;
  if (Array.isArray(node))
    return target.items ? node.map((n) => withNewValues(n, target.items!, root)) : node;
  if (node !== null && typeof node === 'object') {
    // An object used as a map gets entries, not fields.
    const map = target.additionalProperties;
    return {
      ...Object.fromEntries(
        Object.entries(node).map(([key, value]) => {
          const child = target.properties?.[key] ?? map;
          return [key, child ? withNewValues(value, child, root) : value];
        }),
      ),
      ...(map ? {} : { addedLater: true }),
    };
  }
  return target.examples && typeof node === 'string' ? `added_later_${node}` : node;
}
interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  items?: Schema;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema;
  examples?: unknown[];
}

const FROZEN = new URL('./contract/', import.meta.url);
const frozenVersions = readdirSync(FROZEN).filter((v) => v.startsWith('v1.'));

describe.each(frozenVersions)('compatibility with the frozen contract %s', (version) => {
  const frozen = (file: string) =>
    JSON.parse(readFileSync(new URL(`${version}/${file}`, FROZEN), 'utf8'));
  const errors = (schema: object, document: unknown) => {
    const validate = createAjv().compile(schema);
    validate(document);
    return validate.errors ?? [];
  };

  describe.each([
    ['connectors', connectors],
    ['mappings', mappings],
  ])('%s.json', (name, document) => {
    const oldSchema = frozen(`${name}.schema.json`);
    const newSchema = JSON.parse(schemas[`export/v1/${name}.schema.json`]!);

    it('today passes the older schema', () => {
      expect(errors(oldSchema, document)).toEqual([]);
    });

    it('of that version passes the schema of today', () => {
      expect(errors(newSchema, frozen(`${name}.json`))).toEqual([]);
    });

    it('of a later minor version passes the older schema', () => {
      const { schema, schemaVersion: _version, ...content } = document;
      const later = {
        ...(withNewValues(content, newSchema, newSchema) as object),
        schema,
        schemaVersion: '1.9.0',
      };
      expect(JSON.stringify(later)).toContain('added_later');
      expect(errors(oldSchema, later)).toEqual([]);
    });
  });

  it('allows a new mapping system on both sides', () => {
    const later = structuredClone(connectors);
    for (const f of later.families) f.mappings['new-system'] = [];
    expect(errors(frozen('connectors.schema.json'), later)).toEqual([]);
    later.families[0].mappings['new-system'] = [{ value: 'X' }];
    expect(errors(frozen('connectors.schema.json'), later)).not.toEqual([]);

    const source = JSON.parse(readFileSync('schemas/connector-family.schema.json', 'utf8'));
    source.$defs.mappings.required.push('new-system');
    source.$defs.mappings.properties['new-system'] = { $ref: '#/$defs/mappingList' };
    expect(errors(connectorsSchema(source), frozen('connectors.json'))).toEqual([]);
  });

  it('refuses a new value in an enumeration closed for the major version', () => {
    const later = structuredClone(mappings);
    later.systems[0].values[0].candidates[0].inbound = 'added_later';
    expect(errors(frozen('mappings.schema.json'), later)).not.toEqual([]);
  });
});

describe('content kept by the JSON', () => {
  it('keeps every source field, unknown values included', () => {
    expect(connectors.families).toHaveLength(source.families.length);
    source.families.forEach(({ family }, i) => {
      const { $schema: _schema, ...expected } = family;
      // toMatchObject accepts the derived fields, but a lost null or note fails.
      expect(connectors.families[i]).toMatchObject(expected);
    });
  });

  it('indexes the same mappings by value, with the origin of each vocabulary', () => {
    expect(mappings.systems.map((s: IndexedSystem) => s.system)).toEqual([...MAPPING_SYSTEMS]);
    for (const system of mappings.systems as IndexedSystem[]) {
      const key = (family: string, m: object) => JSON.stringify([family, Object.entries(m).sort()]);
      const byValue = system.values.flatMap(({ value, candidates }) =>
        candidates.map(({ family, ...m }) => key(family, { value, ...m })),
      );
      const byFamily = connectors.families.flatMap(
        (f: { id: string; mappings: Record<string, object[]> }) =>
          f.mappings[system.system]!.map((m) => key(f.id, m)),
      );
      expect(byValue.sort()).toEqual(byFamily.sort());
      expect(system.source).toEqual(
        source.vocabularies.find((v) => v.system === system.system)!.source,
      );
    }
  });

  it('gives both files one revision, which follows the content', () => {
    expect(connectors.datasetRevision).toMatch(/^[0-9a-f]{64}$/);
    expect(mappings.datasetRevision).toBe(connectors.datasetRevision);
    const changed = structuredClone(source);
    changed.families[0]!.family.verification.notes.push('Another note.');
    const files = buildExports(changed);
    const revision = JSON.parse(files['connectors.json']).datasetRevision;
    expect(revision).not.toBe(connectors.datasetRevision);
    expect(JSON.parse(files['mappings.json']).datasetRevision).toBe(revision);
  });

  it('gives the same bytes for the same sources', () => {
    expect(buildExports(loadDataset())).toEqual(files);
  });
});

describe('OCPI to OCPP, with the published files only', () => {
  const convert = (standard: string, format: OcpiConnector['format'], country?: string) =>
    ocpiToOcpp(mappings, connectors, { standard, format, ...(country ? { country } : {}) });

  it.each<[string, OcpiConnector['format'], string, string]>([
    ['IEC_62196_T2', 'CABLE', 'iec-62196-type-2', 'cType2'],
    ['IEC_62196_T2', 'SOCKET', 'iec-62196-type-2', 'sType2'],
    ['IEC_62196_T2_COMBO', 'CABLE', 'ccs-combo-2', 'cCCS2'],
    ['SAE_J3400', 'CABLE', 'sae-j3400-nacs', 'cNACS'],
  ])('%s %s is %s, written %s', (standard, format, family, value) => {
    expect(convert(standard, format)).toMatchObject({
      status: 'converted',
      family,
      variant: { id: format === 'CABLE' ? 'vehicle-connector' : 'socket-outlet' },
      ocpp: [{ value, outbound: 'direct' }],
    });
  });

  it('reads the 63 A rating behind the name 64', () => {
    expect(convert('IEC_60309_2_three_64', 'SOCKET')).toMatchObject({
      family: 'iec-60309-63a-3p-n-e-6h',
      variant: { currents: [63] },
      ocpp: [{ value: 'Other3Ph', outbound: 'lossy' }],
    });
  });

  it('converts a shared type letter only where a single family uses it', () => {
    const ambiguous = { status: 'not_identified', candidates: ['jis-c-8303', 'nema-1-15'] };
    expect(convert('DOMESTIC_A', 'SOCKET')).toEqual(ambiguous);
    expect(convert('DOMESTIC_A', 'SOCKET', 'JP')).toEqual(ambiguous);
    expect(convert('DOMESTIC_A', 'SOCKET', 'US')).toMatchObject({
      status: 'converted',
      family: 'nema-1-15',
      ocpp: [{ value: 'Other1PhMax16A', outbound: 'lossy' }],
    });
  });

  it('says that a type F socket shares its OCPP value with type E', () => {
    expect(convert('DOMESTIC_F', 'SOCKET')).toMatchObject({
      family: 'cee-7-schuko',
      ocpp: [{ value: 'sCEE-7-7', outbound: 'lossy' }],
    });
  });

  it('does not convert an approximate or an unknown value', () => {
    expect(convert('TESLA_S', 'CABLE')).toEqual({
      status: 'not_identified',
      candidates: ['sae-j3400-nacs'],
    });
    expect(convert('NEW_VALUE', 'CABLE')).toEqual({ status: 'not_identified', candidates: [] });
  });

  it('does not choose between the ratings of type L sockets', () => {
    // All three share one catch-all value, but not one current.
    expect(convert('DOMESTIC_L', 'SOCKET', 'IT')).toMatchObject({
      status: 'ambiguous_variant',
      family: 'cei-23-50',
      variants: [
        { id: '10a-socket', currents: [10] },
        { id: '16a-socket', currents: [16] },
        { id: 'bipasso-socket', currents: [16] },
      ],
      ocpp: [{ value: 'Other1PhMax16A', outbound: 'lossy' }],
    });
  });

  it('writes nothing for a Brazilian type N socket of unknown rating', () => {
    const result = convert('DOMESTIC_N', 'SOCKET', 'BR');
    expect(result).toMatchObject({ status: 'ambiguous_variant', ocpp: [] });
    expect(result.status === 'ambiguous_variant' && result.variants).toContainEqual({
      id: 'nbr-20a-socket',
      currents: [20],
    });

    const connector = { standard: 'DOMESTIC_N', format: 'SOCKET', country: 'BR' } as const;
    expect(
      ocpiToOcpp(mappings, connectors, { ...connector, variant: 'nbr-20a-socket' }),
    ).toMatchObject({
      status: 'converted',
      variant: { id: 'nbr-20a-socket', currents: [20] },
      ocpp: [{ value: 'Other1PhOver16A' }],
    });
  });

  it('counts the sockets that a value only fits approximately', () => {
    // Type J is the 10 A T13, but the 16 A T23 is listed as partial.
    expect(convert('DOMESTIC_J', 'SOCKET', 'CH')).toMatchObject({
      status: 'ambiguous_variant',
      variants: [{ id: 't13-socket' }, { id: 't23-socket' }],
    });
  });

  it('refuses unknown major versions and files that do not go together', () => {
    const chademo = { standard: 'CHADEMO', format: 'CABLE' } as const;
    const v2 = { schemaVersion: '2.0.0' };
    expect(() => ocpiToOcpp({ ...mappings, ...v2 }, connectors, chademo)).toThrow(/mappings.*2\.0/);
    expect(() => ocpiToOcpp(mappings, { ...connectors, ...v2 }, chademo)).toThrow(
      /connectors.*2\.0/,
    );
    // Same datasetVersion, other content.
    const other = { ...connectors, datasetRevision: '0'.repeat(64) };
    expect(() => ocpiToOcpp(mappings, other, chademo)).toThrow(/different revisions/);
  });

  it('cannot go back to one OCPI value from an ambiguous OCPP one', () => {
    const ocpp = (mappings.systems as IndexedSystem[]).find((s) => s.system === 'ocpp-2.1')!;
    const reading = readValue(ocpp, 'sCEE-7-7');
    expect(reading.status).toBe('candidates');
    expect(reading.candidates.map((c) => c.family)).toEqual(['cee-7-schuko', 'cee-7-type-e']);
    expect(readValue(ocpp, 'cTesla').status).toBe('unmapped');
  });
});

describe('OCPP to OCPI, with the published files only', () => {
  const convert = (
    connectorType: string,
    options: Partial<OcppConnector> = {},
    files = { mappings, connectors },
  ) =>
    ocppToOcpi(files.mappings, files.connectors, {
      ocppVersion: '2.1',
      ocpiVersion: '2.3.0',
      connectorType,
      ...options,
    });
  const versions = (['2.0.1', '2.1'] as const).flatMap((ocppVersion) =>
    (['2.2.1', '2.3.0'] as const).map((ocpiVersion) => ({ ocppVersion, ocpiVersion })),
  );

  describe.each(versions)('OCPP $ocppVersion to OCPI $ocpiVersion', (version) => {
    it.each([
      ['cType2', 'IEC_62196_T2', 'CABLE'],
      ['sType2', 'IEC_62196_T2', 'SOCKET'],
      ['cCCS2', 'IEC_62196_T2_COMBO', 'CABLE'],
      ['cCCS1', 'IEC_62196_T1_COMBO', 'CABLE'],
      ['s309-3P-32A', 'IEC_60309_2_three_32', 'SOCKET'],
    ])('%s is %s, %s', (type, standard, format) => {
      expect(convert(type, version)).toMatchObject({ status: 'converted', standard, format });
    });

    it('offers types E and F for sCEE-7-7 without choosing', () => {
      expect(convert('sCEE-7-7', version)).toEqual({
        status: 'unresolved',
        possible: [
          {
            family: 'cee-7-schuko',
            variant: 'cee-7-3-socket',
            format: 'SOCKET',
            standard: 'DOMESTIC_F',
          },
          {
            family: 'cee-7-type-e',
            variant: 'cee-7-5-socket',
            format: 'SOCKET',
            standard: 'DOMESTIC_E',
          },
        ],
      });
    });

    it('leaves cTesla, sentinels, catch-alls and unknown values without a type', () => {
      expect(convert('cTesla', version)).toEqual({ status: 'unmapped', reason: 'ambiguous' });
      expect(convert('Undetermined', version)).toEqual({ status: 'unmapped', reason: 'sentinel' });
      expect(convert('cNew', version)).toEqual({ status: 'unmapped', reason: 'unknown_value' });
      expect(convert('Other1PhMax16A', version).status).toBe('unresolved');
      expect(convert('Pan', version).status).toBe('unresolved');
    });
  });

  it('publishes NACS and MCS only in the OCPI version that has them', () => {
    expect(convert('cNACS')).toMatchObject({ standard: 'SAE_J3400', format: 'CABLE' });
    expect(convert('cMCS')).toMatchObject({ standard: 'MCS', format: 'CABLE' });
    expect(convert('cNACS', { ocpiVersion: '2.2.1' })).toMatchObject({
      status: 'no_exact_standard',
      family: 'sae-j3400-nacs',
      approximate: [{ value: 'TESLA_S', outbound: 'conditional' }],
    });
    expect(convert('cMCS', { ocpiVersion: '2.2.1' })).toEqual({
      status: 'no_exact_standard',
      family: 'mcs',
      approximate: [],
    });
    // In the OCPP 2.1 list only.
    expect(convert('cNACS', { ocppVersion: '2.0.1' })).toEqual({
      status: 'unmapped',
      reason: 'unknown_value',
    });
  });

  it('uses what was verified on the station', () => {
    expect(convert('sCEE-7-7', { verified: { family: 'cee-7-type-e' } })).toMatchObject({
      status: 'converted',
      standard: 'DOMESTIC_E',
    });
    // The three type L sockets have the same OCPI type.
    expect(convert('Other1PhMax16A', { verified: { family: 'cei-23-50' } })).toMatchObject({
      status: 'converted',
      standard: 'DOMESTIC_L',
      variants: ['10a-socket', '16a-socket', 'bipasso-socket'],
    });
    // The Swiss ones do not: T23 only fits type J approximately.
    const swiss = (variant?: string) =>
      convert('Other1PhMax16A', {
        verified: { family: 'sn-441011', ...(variant ? { variant } : {}) },
      });
    expect(swiss().status).toBe('unresolved');
    expect(swiss('t13-socket')).toMatchObject({ status: 'converted', standard: 'DOMESTIC_J' });
    expect(swiss('t23-socket')).toMatchObject({
      status: 'no_exact_standard',
      approximate: [{ value: 'DOMESTIC_J', outbound: 'conditional' }],
    });
    expect(() => convert('sCEE-7-7', { verified: { family: 'bs-1363' } })).toThrow(/cannot be/);
  });

  it('never writes a deprecated OCPI value', () => {
    const later = structuredClone(mappings);
    const ocpi = (later.systems as IndexedSystem[]).find((s) => s.system === 'ocpi-2.3.0')!;
    for (const c of ocpi.values.find((v) => v.value === 'CHADEMO')!.candidates)
      c.outbound = 'never';
    expect(convert('cG105', {}, { mappings: later, connectors })).toEqual({
      status: 'no_exact_standard',
      family: 'chademo',
      approximate: [],
    });
  });

  it('needs no rating and returns none', () => {
    const unrated = structuredClone(connectors);
    for (const f of unrated.families) f.electricalProfiles = [];
    const result = convert('cType2', {}, { mappings, connectors: unrated });
    expect(result).toEqual(convert('cType2'));
    expect(Object.keys(result).sort()).toEqual([
      'family',
      'format',
      'standard',
      'status',
      'variants',
    ]);
  });

  it('refuses unknown major versions and files that do not go together', () => {
    const v2 = { schemaVersion: '2.0.0' };
    const run = (m: object, c: object) => () =>
      convert(
        'cType2',
        {},
        { mappings: { ...mappings, ...m }, connectors: { ...connectors, ...c } },
      );
    expect(run(v2, {})).toThrow(/mappings.*2\.0/);
    expect(run({}, v2)).toThrow(/connectors.*2\.0/);
    expect(run({}, { datasetRevision: '0'.repeat(64) })).toThrow(/different revisions/);
  });
});

describe('the reference reader and both examples', () => {
  const system = (name: string) =>
    (mappings.systems as IndexedSystem[]).find((s) => s.system === name)!;
  const roleOf = (family: string, role: string): string[] =>
    connectors.families
      .find((f: { id: string }) => f.id === family)
      .variants.filter((v: { role: string }) => v.role === role)
      .map((v: { id: string }) => v.id);
  const countries = ['FR', 'JP', 'CN', 'AR', 'CH', 'US'];

  /** Parts of one role that the reference reader leaves possible, or null without an identity. */
  const expectedParts = (from: string, value: string, country: string, role: string) => {
    const reading = readValue(system(from), value, { country });
    if (reading.status !== 'identified') return null;
    const { family, variants } = reading;
    const parts = roleOf(family, role).filter((id) => !variants || variants.includes(id));
    return parts.length > 0 ? { family, parts } : null;
  };

  it('agree on the parts of every OCPI value', () => {
    for (const { value } of system('ocpi-2.3.0').values) {
      for (const country of countries) {
        for (const [format, role] of [
          ['SOCKET', 'socket_outlet'],
          ['CABLE', 'vehicle_connector'],
        ] as const) {
          const r = ocpiToOcpp(mappings, connectors, { standard: value, format, country });
          const parts =
            r.status === 'not_identified'
              ? null
              : {
                  family: r.family,
                  parts: (r.status === 'converted' ? [r.variant] : r.variants).map((v) => v.id),
                };
          expect(parts, `${value} ${format} ${country}`).toEqual(
            expectedParts('ocpi-2.3.0', value, country, role),
          );
        }
      }
    }
  });

  it.each(['2.0.1', '2.1'] as const)('agree on every OCPP %s value', (ocppVersion) => {
    let converted = 0;
    for (const { value } of system(`ocpp-${ocppVersion}`).values) {
      for (const country of countries) {
        const r = ocppToOcpi(mappings, connectors, {
          ocppVersion,
          ocpiVersion: '2.3.0',
          connectorType: value,
          country,
        });
        if (r.status !== 'converted') continue;
        converted++;
        const role = r.format === 'SOCKET' ? 'socket_outlet' : 'vehicle_connector';
        expect({ family: r.family, parts: r.variants }).toEqual(
          expectedParts(`ocpp-${ocppVersion}`, value, country, role),
        );
        // Reading the OCPI type back never leads to another family.
        const back = readValue(system('ocpi-2.3.0'), r.standard, { country });
        expect(back).toMatchObject({ status: 'identified', family: r.family });
      }
    }
    expect(converted).toBeGreaterThan(0);
  });
});
