import { describe, expect, it } from 'vite-plus/test';
import { loadDataset } from '../src/lib/dataset.ts';
import { MAPPING_SYSTEMS, type MappingSystem } from '../src/lib/model.ts';

// Runs on the real data: these are interoperability rules, see docs/data-model.md.
const families = loadDataset().families.map((f) => f.family);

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

describe('external mappings', () => {
  it.each(MAPPING_SYSTEMS)('%s: a value listed by several families identifies none', (system) => {
    const values = new Set(families.flatMap((f) => f.mappings[system].map((m) => m.value)));
    const ambiguous = [...values].filter(
      (v) => candidates(system, v).length > 1 && identify(system, v).length > 0,
    );
    expect(ambiguous).toEqual([]);
  });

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
  });
});
