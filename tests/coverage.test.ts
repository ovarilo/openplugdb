import { describe, expect, it } from 'vite-plus/test';
import {
  coverageBaseline,
  coverageMarkdown,
  coverageReport,
  vocabularyCoverage,
} from '../src/lib/coverage.ts';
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

describe('coverageReport', () => {
  it('reports the reasons, shared values, sources and drawings that are missing', () => {
    const f = family();
    const other = family({ id: 'other-plug' });
    f.sources[0]!.type = 'encyclopedia';
    other.sources[0]!.type = 'standard_abstract';
    const ds = dataset([f, other]);
    const ocpi = ds.vocabularies.find((v) => v.system === 'ocpi-2.2.1')!;
    ocpi.values[1]!.unmapped = { reason: 'ambiguous', note: 'Why.' };
    ocpi.values[1]!.deprecated = true;

    const report = coverageReport(ds);
    expect(report.systems.find((s) => s.system === 'ocpi-2.2.1')).toMatchObject({
      total: 2,
      exact: ['DOMESTIC_C'],
      deprecated: ['DOMESTIC_F'],
      shared: [{ value: 'DOMESTIC_C', families: ['test-plug', 'other-plug'], composite: false }],
      reasons: { ambiguous: [{ value: 'DOMESTIC_F', note: 'Why.' }], sentinel: [] },
    });
    expect(report.families).toMatchObject([
      {
        id: 'test-plug',
        noPrimarySource: true,
        profilesWithoutPrimary: ['ac'],
        variantsWithoutDrawing: ['plug', 'socket'],
      },
      { id: 'other-plug', noPrimarySource: false, profilesWithoutPrimary: [] },
    ]);
    expect(coverageMarkdown(report)).toContain('| `ocpi-2.2.1` | `DOMESTIC_F` |');
  });
});

describe('published dataset', () => {
  const published = loadDataset();

  it('keeps the coverage of every vocabulary unless the baseline changes too', async () => {
    // Intended change: run `bun run test -u` and review the diff of the baseline.
    const baseline = coverageBaseline(coverageReport(published));
    await expect(`${JSON.stringify(baseline, null, 2)}\n`).toMatchFileSnapshot(
      './coverage-baseline.json',
    );
  });

  it('maps no value missing from its vocabulary, and gives one reason per unmapped value', () => {
    for (const s of coverageReport(published).systems) {
      expect(s.unlisted).toEqual([]);
      const explained = Object.values(s.reasons).flatMap((values) => values.map((v) => v.value));
      expect(explained.sort()).toEqual([...s.unmapped].sort());
      expect(s.exact.length + s.inexact.length + s.unmapped.length).toBe(s.total);
    }
  });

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
