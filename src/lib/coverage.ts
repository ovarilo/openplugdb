import type { Dataset } from './dataset.ts';
import { mappingIndex, type Candidate, type IndexedValue } from './mappings.ts';
import {
  UNMAPPED_REASONS,
  type MappingSystem,
  type Source,
  type UnmappedReason,
  type Vocabulary,
} from './model.ts';

export interface VocabularyCoverage {
  /** Listed values mapped as `exact` by at least one family. */
  exact: string[];
  /** Listed values mapped only as `broader`, `narrower` or `partial`. */
  inexact: string[];
  /** Listed values no family maps. */
  unmapped: string[];
  /** Mapped values absent from mappings/<system>.json (possible in an open vocabulary). */
  unlisted: string[];
}

const isExact = (v: IndexedValue) => v.candidates.some((c) => c.match === 'exact');
const names = (values: IndexedValue[]) => values.map((v) => v.value);

function coverageOf(values: IndexedValue[]): VocabularyCoverage {
  const listed = values.filter((v) => v.listed);
  return {
    exact: names(listed.filter(isExact)),
    inexact: names(listed.filter((v) => v.candidates.length > 0 && !isExact(v))),
    unmapped: names(listed.filter((v) => v.candidates.length === 0)),
    unlisted: names(values.filter((v) => !v.listed)),
  };
}

/** Compares the values listed in a vocabulary with those the families map, in both directions. */
export function vocabularyCoverage(dataset: Dataset, system: MappingSystem): VocabularyCoverage {
  return coverageOf(mappingIndex(dataset).find((s) => s.system === system)?.values ?? []);
}

export interface SystemReport extends VocabularyCoverage {
  system: MappingSystem;
  name: string;
  vocabulary: Vocabulary['vocabulary'];
  /** Number of listed values. */
  total: number;
  /** Values, mapped or not, that the external system has deprecated. */
  deprecated: string[];
  /** Values that several families list, so that they identify none on their own. */
  shared: { value: string; families: string[]; composite: boolean }[];
  /** The `unmapped` values by reason. Values without any reason are rejected by the validator. */
  reasons: Record<UnmappedReason, { value: string; label?: string; note: string }[]>;
}

export interface FamilyReport {
  id: string;
  name: string;
  /** No source of the family is a standard, its abstract or a regulation. */
  noPrimarySource: boolean;
  /** Electrical profiles that cite no such source. */
  profilesWithoutPrimary: string[];
  /** Variants without any drawing (icons do not count). */
  variantsWithoutDrawing: string[];
  variants: number;
  profiles: number;
}

export interface CoverageReport {
  systems: SystemReport[];
  families: FamilyReport[];
}

/** Rank 1 of docs/provenance.md. */
const PRIMARY: Source['type'][] = ['standard', 'standard_abstract', 'regulation'];

export function coverageReport(dataset: Dataset): CoverageReport {
  const systems = mappingIndex(dataset).map((s): SystemReport => {
    const families = (v: IndexedValue) => [...new Set(v.candidates.map((c) => c.family))];
    const because = (reason: UnmappedReason) =>
      s.values.flatMap(({ value, label, unmapped }) =>
        unmapped?.reason === reason
          ? [{ value, ...(label === undefined ? {} : { label }), note: unmapped.note }]
          : [],
      );
    return {
      system: s.system,
      name: s.name,
      vocabulary: s.vocabulary,
      total: s.values.filter((v) => v.listed).length,
      ...coverageOf(s.values),
      deprecated: names(s.values.filter((v) => v.deprecated)),
      shared: s.values
        .filter((v) => families(v).length > 1)
        .map((v) => ({ value: v.value, families: families(v), composite: v.composite ?? false })),
      reasons: Object.fromEntries(
        UNMAPPED_REASONS.map((r) => [r, because(r)]),
      ) as SystemReport['reasons'],
    };
  });

  const families = dataset.families.map(({ family: f }): FamilyReport => {
    const primary = new Set(f.sources.filter((s) => PRIMARY.includes(s.type)).map((s) => s.id));
    return {
      id: f.id,
      name: f.name,
      noPrimarySource: primary.size === 0,
      profilesWithoutPrimary: f.electricalProfiles
        .filter((p) => !p.sourceRefs.some((ref) => primary.has(ref)))
        .map((p) => p.id),
      variantsWithoutDrawing: f.variants
        .filter((v) => v.visuals.every((x) => x.kind === 'icon'))
        .map((v) => v.id),
      variants: f.variants.length,
      profiles: f.electricalProfiles.length,
    };
  });
  return { systems, families };
}

/**
 * What each external value resolves to, one line per candidate, and the reason of those without a
 * family. Compared with tests/coverage-baseline.json, so that no meaning changes unnoticed.
 */
export function coverageBaseline(dataset: Dataset) {
  const line = (c: Candidate) =>
    [
      `${c.family}${c.variants ? `[${[...c.variants].sort().join(', ')}]` : ''}`,
      `${c.match}, ${c.inbound}, ${c.outbound}`,
      ...(c.context
        ? [`in ${[...(c.context.regions ?? []), ...(c.context.countries ?? [])].sort().join(', ')}`]
        : []),
    ].join(': ');
  return Object.fromEntries(
    mappingIndex(dataset).map(({ system, values }) => [
      system,
      {
        mapped: Object.fromEntries(
          values
            .filter((v) => v.candidates.length > 0)
            .map((v) => [v.value, v.candidates.map(line).sort()]),
        ),
        unmapped: Object.fromEntries(
          values
            .filter((v) => v.candidates.length === 0)
            .map((v) => [v.value, v.unmapped?.reason ?? null]),
        ),
        unlisted: names(values.filter((v) => !v.listed)),
      },
    ]),
  );
}

export const REASON_LABEL: Record<UnmappedReason, string> = {
  sentinel: 'Unknown, other or unspecified',
  not_connector: 'Not an electrical connector',
  ambiguous: 'Does not say which connector',
  no_family: 'Connector not described in OpenPlugDB',
};

const cell = (text: string) => text.replaceAll('|', '\\|');
const code = (values: string[]) =>
  values.length === 0 ? '' : values.map((v) => `\`${cell(v)}\``).join(', ');
const table = (header: string[], rows: (string | number)[][]) =>
  [header, header.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

/** The report as Markdown, for the CI summary and the terminal. */
export function coverageMarkdown({ systems, families }: CoverageReport): string {
  const missing = families.filter((f) => f.profilesWithoutPrimary.length > 0 || f.noPrimarySource);
  const undrawn = families.filter((f) => f.variantsWithoutDrawing.length > 0);
  return `# Mapping coverage and provenance gaps

## Vocabularies

${table(
  [
    'System',
    'List',
    'Values',
    'Exact',
    'Approximate',
    ...UNMAPPED_REASONS.map((r) => REASON_LABEL[r]),
    'Unlisted',
    'Deprecated',
  ],
  systems.map((s) => [
    `\`${s.system}\``,
    s.vocabulary,
    s.total,
    s.exact.length,
    s.inexact.length,
    ...UNMAPPED_REASONS.map((r) => s.reasons[r].length),
    s.unlisted.length,
    s.deprecated.length,
  ]),
)}

Deprecated values are also counted in the other columns.

## Values without a family

${table(
  ['System', 'Value', 'Reason', 'Note'],
  systems.flatMap((s) =>
    UNMAPPED_REASONS.flatMap((r) =>
      s.reasons[r].map((v) => [
        `\`${s.system}\``,
        `\`${cell(v.value)}\`${v.label ? ` ${cell(v.label)}` : ''}`,
        REASON_LABEL[r],
        cell(v.note),
      ]),
    ),
  ),
)}

## Values shared by several families

${table(
  ['System', 'Value', 'Families'],
  systems.flatMap((s) =>
    s.shared.map((v) => [
      `\`${s.system}\``,
      `\`${cell(v.value)}\``,
      `${v.families.length}${v.composite ? ', together' : ''}: ${v.families.join(', ')}`,
    ]),
  ),
)}

## Families without a primary source

${missing.length} of ${families.length} families have an electrical profile, or everything, without a standard, its abstract or a regulation as source.

${table(
  ['Family', 'Any primary source', 'Profiles without one'],
  missing.map((f) => [
    `\`${f.id}\``,
    f.noPrimarySource ? 'no' : 'yes',
    `${f.profilesWithoutPrimary.length} of ${f.profiles}${f.profilesWithoutPrimary.length > 0 ? `: ${code(f.profilesWithoutPrimary)}` : ''}`,
  ]),
)}

## Families with missing drawings

${undrawn.length} of ${families.length} families have a variant without a drawing.

${table(
  ['Family', 'Variants without a drawing'],
  undrawn.map((f) => [
    `\`${f.id}\``,
    `${f.variantsWithoutDrawing.length} of ${f.variants}: ${code(f.variantsWithoutDrawing)}`,
  ]),
)}
`;
}
