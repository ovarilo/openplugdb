import { describe, expect, it } from 'vite-plus/test';
import { vocabularyCoverage } from '../src/lib/coverage.ts';
import { loadDataset } from '../src/lib/dataset.ts';
import { buildCsv, buildJson } from '../src/lib/export.ts';
import type { MappingSystem } from '../src/lib/model.ts';
import { dataset, family } from './fixtures.ts';

describe('vocabularyCoverage', () => {
  it('separates exact, inexact, unmapped and unlisted values', () => {
    const f = family();
    f.mappings['ocpi-2.2.1'] = [
      { value: 'DOMESTIC_C', match: 'broader' },
      { value: 'NOT_LISTED', match: 'exact' },
    ];
    expect(vocabularyCoverage(dataset([f]), 'ocpi-2.2.1')).toEqual({
      exact: [],
      inexact: ['DOMESTIC_C'],
      unmapped: ['DOMESTIC_F'],
      unlisted: ['NOT_LISTED'],
    });
  });
});

describe('published dataset', () => {
  const published = loadDataset();

  it('maps every OCPI 2.3.0 connector type and no other value', () => {
    const coverage = vocabularyCoverage(published, 'ocpi-2.3.0');
    expect(coverage.unmapped).toEqual([]);
    expect(coverage.unlisted).toEqual([]);
    // Codes without an exact family: extend or shorten this list on purpose only.
    expect(coverage.inexact).toEqual(['DOMESTIC_C', 'DOMESTIC_D', 'TESLA_S']);
  });

  // The "64" values are names of the 63 A size (docs/data-model.md, "63 A and 64").
  const aliases: [MappingSystem, string][] = [
    ['ocpi-2.1.1', 'IEC_60309_2_three_64'],
    ['ocpi-2.2.1', 'IEC_60309_2_three_64'],
    ['ocpi-2.3.0', 'IEC_60309_2_three_64'],
    ['datex2-3', 'iec60309x2three64'],
    ['datex2-afir-3.7', 'iec60309x2three64'],
    ['emip-0.7.4', '36'],
    ['emip-0.7.4-footprint', '30'],
  ];

  it.each(aliases)('round-trips the %s value %s to a 63 A rating', (system, value) => {
    const id = 'iec-60309-63a-3p-n-e-6h';
    // Import: the external value leads to this family only, and the note says why.
    const targets = published.families
      .map((l) => l.family)
      .filter((f) => f.mappings[system].some((m) => m.value === value));
    expect(targets.map((f) => f.id)).toEqual([id]);
    const mapping = targets[0]!.mappings[system].find((m) => m.value === value)!;
    expect(mapping.note).toMatch(/63 A size/);

    // Export: the value is kept as is and the rating stays 63 A.
    const { families } = JSON.parse(buildJson(published, { version: 'test' }));
    const exported = families.find((f: { id: string }) => f.id === id);
    expect(exported.mappings[system]).toContainEqual({
      ...mapping,
      inbound: 'identity',
      outbound: 'direct',
    });
    expect(exported.electricalProfiles.map((p: { current: unknown }) => p.current)).toEqual([
      { qualifier: 'rated', value: 63 },
    ]);
    const rows = buildCsv(published).split('\n');
    expect(rows.filter((r) => r.includes(id)).some((r) => /\b64 A\b/.test(r))).toBe(false);
  });
});
