import { describe, expect, it } from 'vite-plus/test';
import { ocpiToOcpp, type OcpiConnector } from '../examples/ocpi-to-ocpp.ts';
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
      ocpp: [{ value, outbound: 'direct' }],
    });
  });

  it('reads the 63 A rating behind the name 64', () => {
    expect(convert('IEC_60309_2_three_64', 'SOCKET')).toMatchObject({
      family: 'iec-60309-63a-3p-n-e-6h',
      currents: [63],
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

  it('refuses a major version it does not know', () => {
    expect(() =>
      ocpiToOcpp({ ...mappings, schemaVersion: '2.0.0' }, connectors, {
        standard: 'CHADEMO',
        format: 'CABLE',
      }),
    ).toThrow(/2\.0\.0/);
  });

  it('identifies the same families as the reference rules', () => {
    const ocpi = (mappings.systems as IndexedSystem[]).find((s) => s.system === 'ocpi-2.3.0')!;
    for (const { value } of ocpi.values) {
      for (const country of ['FR', 'JP', 'CN', 'AR']) {
        const reading = readValue(ocpi, value, { country });
        for (const format of ['SOCKET', 'CABLE'] as const) {
          const result = convert(value, format, country);
          if (result.status === 'converted')
            expect(reading).toMatchObject({ status: 'identified', family: result.family });
        }
      }
    }
  });

  it('cannot go back to one OCPI value from an ambiguous OCPP one', () => {
    const ocpp = (mappings.systems as IndexedSystem[]).find((s) => s.system === 'ocpp-2.1')!;
    const reading = readValue(ocpp, 'sCEE-7-7');
    expect(reading.status).toBe('candidates');
    expect(reading.candidates.map((c) => c.family)).toEqual(['cee-7-schuko', 'cee-7-type-e']);
    expect(readValue(ocpp, 'cTesla').status).toBe('unmapped');
  });
});
