import { describe, expect, it } from 'vite-plus/test';
import { loadDataset } from '../src/lib/dataset.ts';
import {
  mappingIndex,
  readValue,
  validateMappings,
  writeValues,
  type Place,
  type Reading,
} from '../src/lib/mappings.ts';
import { MAPPING_SYSTEMS, type MappingSystem } from '../src/lib/model.ts';

// Runs on the real data: these are interoperability rules, see docs/data-model.md.
const families = loadDataset().families.map((f) => f.family);
const index = mappingIndex(loadDataset());
const read = (system: MappingSystem, value: string, place?: Place) =>
  readValue(
    index.find((s) => s.system === system)!,
    value,
    place,
  );

const matchesOf = (system: MappingSystem, value: string) =>
  families.flatMap((f) =>
    f.mappings[system].filter((m) => m.value === value).map((m) => ({ id: f.id, match: m.match })),
  );

/** Families an importer may take as the identity of an external value. */
const identify = (system: MappingSystem, value: string) => [
  ...new Set(
    matchesOf(system, value)
      .filter((m) => m.match === 'exact' || m.match === 'narrower')
      .map((m) => m.id),
  ),
];

const candidates = (system: MappingSystem, value: string) =>
  [...new Set(matchesOf(system, value).map((m) => m.id))].sort();

/** Families whose identity the value can give; more than one is always an error. */
const identityHolders = (system: MappingSystem, value: string) => [
  ...new Set(
    index
      .find((s) => s.system === system)!
      .values.find((v) => v.value === value)!
      .candidates.filter((c) => c.inbound === 'identity' || c.inbound === 'default')
      .map((c) => c.family),
  ),
];

describe('external mappings', () => {
  it.each(MAPPING_SYSTEMS)('%s: a value identifies at most one family', (system) => {
    const values = index.find((s) => s.system === system)!.values.map((v) => v.value);
    expect(values.filter((v) => identityHolders(system, v).length > 1)).toEqual([]);
  });

  it.each(MAPPING_SYSTEMS)(
    '%s: several families never give an identity without a place',
    (system) => {
      const vocabulary = index.find((s) => s.system === system)!;
      const wrong = vocabulary.values
        .filter((v) => new Set(v.candidates.map((c) => c.family)).size > 1)
        .filter((v) => readValue(vocabulary, v.value).status === 'identified')
        .map((v) => v.value);
      expect(wrong).toEqual([]);
    },
  );

  it.each<[MappingSystem, string, string[]]>([
    ['tomtom', 'Tesla', ['iec-62196-type-2', 'sae-j3400-nacs']],
    ['here', '68', ['sae-j3400-nacs']],
    ['irve-2.3.0', 'prise_type_combo_ccs', ['ccs-combo-2']],
    ['irve-2.3.0', 'prise_type_ef', ['cee-7-schuko', 'cee-7-type-e']],
    ['nobil', '39', ['ccs-combo-2']],
    ['nobil', '50', ['cee-7-schuko', 'iec-62196-type-2']],
    ['nobil', '60', ['iec-62196-type-1', 'iec-62196-type-2']],
    ['google-places', 'EV_CONNECTOR_TYPE_UNSPECIFIED_GB_T', ['gb-t-20234-2-ac', 'gb-t-20234-3-dc']],
    ['ocpp-2.0.1', 'sCEE-7-7', ['cee-7-schuko', 'cee-7-type-e']],
    ['ocpp-2.1', 'sCEE-7-7', ['cee-7-schuko', 'cee-7-type-e']],
  ])('%s %s gives candidates, not an identity', (system, value, expected) => {
    expect(candidates(system, value)).toEqual(expected);
    expect(identify(system, value)).toEqual([]);
    expect(identityHolders(system, value)).toEqual([]);
  });

  it.each<[MappingSystem, string]>([
    ['ocpp-2.0.1', 'Other1PhMax16A'],
    ['ocpp-2.1', 'Other1PhMax16A'],
    ['ocpp-2.0.1', 'Other1PhOver16A'],
    ['ocpp-2.1', 'Other1PhOver16A'],
    ['google-places', 'EV_CONNECTOR_TYPE_UNSPECIFIED_WALL_OUTLET'],
    ['tomtom', 'StandardHouseholdCountrySpecific'],
  ])('%s %s is a catch-all: broader everywhere', (system, value) => {
    const matches = matchesOf(system, value);
    expect(matches.length).toBeGreaterThan(0);
    expect(new Set(matches.map((m) => m.match))).toEqual(new Set(['broader']));
  });

  it.each<[MappingSystem, string]>([
    ['ocpp-2.0.1', 'cTesla'],
    ['ocpp-2.1', 'cTesla'],
    ['nobil', '40'],
    ['google-places', 'EV_CONNECTOR_TYPE_TESLA'],
  ])('%s %s names no single connector and stays unmapped', (system, value) => {
    expect(candidates(system, value)).toEqual([]);
    expect(read(system, value)).toMatchObject({
      status: 'unmapped',
      reason: { reason: 'ambiguous' },
      candidates: [],
    });
  });
});

describe('readValue on the published data', () => {
  const ids = (reading: Reading) => reading.candidates.map((c) => c.family);

  // Type A, B and I values are defined by one national standard and reused by others.
  it.each<[MappingSystem, string, string, string, string]>([
    ['ocpi-2.3.0', 'DOMESTIC_A', 'nema-1-15', 'JP', 'jis-c-8303'],
    ['ocpi-2.1.1', 'DOMESTIC_B', 'nema-5-15', 'JP', 'jis-c-8303'],
    ['ocpi-2.3.0', 'DOMESTIC_I', 'as-nzs-3112', 'CN', 'gb-1002'],
    ['datex2-3', 'domesticI', 'as-nzs-3112', 'AR', 'iram-2073'],
    ['emip-0.7.4', '29', 'nema-1-15', 'JP', 'jis-c-8303'],
    ['emip-0.7.4-footprint', '28', 'as-nzs-3112', 'CN', 'gb-1002'],
  ])(
    '%s %s needs a country: %s by default, in %s also %s',
    (system, value, main, country, local) => {
      expect(read(system, value).status).toBe('candidates');
      expect(ids(read(system, value))).toEqual(expect.arrayContaining([main, local]));

      // Where another family uses the value, none is chosen.
      const there = read(system, value, { country });
      expect(there.status).toBe('candidates');
      expect(new Set(ids(there))).toEqual(new Set([main, local]));

      // Everywhere else the value keeps the meaning its definition gives.
      expect(read(system, value, { country: 'US' })).toMatchObject({
        status: 'identified',
        family: main,
      });
    },
  );

  it('narrows the Tesla value of TomTom by region without identifying a connector', () => {
    expect(ids(read('tomtom', 'Tesla'))).toEqual(['iec-62196-type-2', 'sae-j3400-nacs']);
    const europe = read('tomtom', 'Tesla', { region: 'europe' });
    expect([europe.status, ids(europe)]).toEqual(['candidates', ['iec-62196-type-2']]);
    const america = read('tomtom', 'Tesla', { region: 'north_america' });
    expect([america.status, ids(america)]).toEqual(['candidates', ['sae-j3400-nacs']]);
    expect(read('tomtom', 'Tesla', { region: 'asia' })).toEqual({
      status: 'unmapped',
      candidates: [],
    });
  });

  it.each(['50', '60'])('reads the combined NOBIL value %s as several connectors', (value) => {
    const reading = read('nobil', value);
    expect(reading.status).toBe('composite');
    expect(reading.candidates).toHaveLength(2);
    expect(new Set(reading.candidates.map((c) => c.outbound))).toEqual(new Set(['conditional']));
  });

  it('never identifies CCS or E/F from IRVE, even with a single candidate', () => {
    expect(read('irve-2.3.0', 'prise_type_combo_ccs', { country: 'FR' }).status).toBe('candidates');
    expect(read('irve-2.3.0', 'prise_type_ef', { country: 'FR' }).status).toBe('candidates');
  });

  it('keeps the variants of a value more precise than the family', () => {
    expect(read('emip-0.7.4', '8')).toMatchObject({
      status: 'identified',
      family: 'iec-62196-type-2',
      variants: ['socket-outlet'],
    });
    expect(read('ocpi-2.3.0', 'IEC_62196_T2')).not.toHaveProperty('variants');
  });

  it('separates the variants a value is defined as from all those it can mean', () => {
    // Type J is the 10 A T12 and T13, but the 16 A T23 socket accepts it too.
    const reading = read('ocpi-2.3.0', 'DOMESTIC_J', { country: 'CH' });
    expect(reading).toMatchObject({
      status: 'identified',
      family: 'sn-441011',
      exactVariants: ['t12-plug', 't13-socket'],
    });
    expect(reading.status === 'identified' && reading.variants?.toSorted()).toEqual([
      't12-plug',
      't13-socket',
      't23-socket',
    ]);
  });

  it('separates sentinels, non-connectors and values missing from the list', () => {
    expect(read('google-places', 'EV_CONNECTOR_TYPE_OTHER')).toMatchObject({
      status: 'unmapped',
      reason: { reason: 'sentinel' },
    });
    expect(read('nobil', '70')).toMatchObject({ reason: { reason: 'not_connector' } });
    expect(read('ocpi-2.3.0', 'SOMETHING_NEW')).toEqual({
      status: 'unknown_value',
      candidates: [],
    });
  });
});

describe('writeValues on the published data', () => {
  const write = (system: MappingSystem, family: string, variant?: string, place?: Place) =>
    writeValues(
      index.find((s) => s.system === system)!,
      variant ? { family, variant } : { family },
      place,
    ).map((w) => [w.value, w.outbound]);

  it('exports a Japanese socket as an approximate type A', () => {
    expect(write('ocpi-2.3.0', 'jis-c-8303', '2-pin-socket', { country: 'JP' })).toEqual([
      ['DOMESTIC_A', 'conditional'],
    ]);
  });

  it('writes nothing directly while the variant is unknown', () => {
    const type2 = (variant?: string) =>
      writeValues(
        index.find((s) => s.system === 'ocpp-2.1')!,
        variant ? { family: 'iec-62196-type-2', variant } : { family: 'iec-62196-type-2' },
      ).map((w) => [w.value, w.outbound, w.requires]);
    expect(type2()).toEqual([
      ['cType2', 'conditional', ['variant']],
      ['sType2', 'conditional', ['variant']],
    ]);
    expect(type2('vehicle-connector')).toEqual([['cType2', 'direct', []]]);
    expect(type2('socket-outlet')).toEqual([['sType2', 'direct', []]]);
    expect(type2('plug')).toEqual([]);
  });

  it('asks for the place of a value limited to a context', () => {
    const tesla = (place?: Place) =>
      writeValues(
        index.find((s) => s.system === 'tomtom')!,
        { family: 'sae-j3400-nacs' },
        place,
      ).find((w) => w.value === 'Tesla')?.requires;
    expect(tesla()).toEqual(['place']);
    // The value has a region: a country alone does not settle it.
    expect(tesla({ country: 'US' })).toEqual(['place']);
    expect(tesla({ region: 'north_america' })).toEqual([]);
    expect(tesla({ region: 'europe' })).toBeUndefined();
  });

  it('puts the precise value first and combined values as conditional', () => {
    expect(write('nobil', 'iec-62196-type-2')).toEqual([
      ['32', 'direct'],
      ['50', 'conditional'],
      ['60', 'conditional'],
    ]);
  });

  it('writes catch-all values as lossy', () => {
    expect(write('ocpp-2.1', 'nema-1-15', '1-15r-receptacle')).toEqual([
      ['Other1PhMax16A', 'lossy'],
    ]);
  });

  it('never writes a deprecated value', () => {
    expect(write('here', 'iec-62196-type-2')).toEqual([['31', 'direct']]);
    expect(read('here', '54')).toMatchObject({ status: 'identified', family: 'iec-62196-type-2' });
  });
});

describe('validateMappings', () => {
  const published = loadDataset();

  it('accepts the published data', () => {
    expect(validateMappings(published)).toEqual([]);
  });

  it('requires a reason for each unmapped value, and only for those', () => {
    const ds = structuredClone(published);
    const nobil = ds.vocabularies.find((v) => v.system === 'nobil')!.values;
    delete nobil.find((v) => v.value === '70')!.unmapped;
    nobil.find((v) => v.value === '32')!.unmapped = { reason: 'sentinel', note: 'x' };
    const issues = validateMappings(ds).join('\n');
    expect(issues).toMatch(/'70' is listed by no family/);
    expect(issues).toMatch(/'32' is marked 'unmapped' but listed by 'iec-62196-type-2'/);
  });

  it('refuses an identity shared with an entry that has no context', () => {
    const ds = structuredClone(published);
    const jis = ds.families.find((l) => l.family.id === 'jis-c-8303')!.family;
    delete jis.mappings['ocpi-2.3.0'][0]!.context;
    expect(validateMappings(ds).join('\n')).toMatch(/'DOMESTIC_A' is 'exact' for 'nema-1-15'/);
  });
});
