import type { Dataset } from './dataset.ts';
import type { MappingSystem } from './model.ts';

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

/** Compares the values listed in a vocabulary with those the families map, in both directions. */
export function vocabularyCoverage(dataset: Dataset, system: MappingSystem): VocabularyCoverage {
  const listed =
    dataset.vocabularies.find((v) => v.system === system)?.values.map((v) => v.value) ?? [];
  const mappings = dataset.families.flatMap((l) => l.family.mappings[system]);
  const mapped = new Set(mappings.map((m) => m.value));
  const exact = new Set(mappings.filter((m) => m.match === 'exact').map((m) => m.value));
  return {
    exact: listed.filter((v) => exact.has(v)),
    inexact: listed.filter((v) => mapped.has(v) && !exact.has(v)),
    unmapped: listed.filter((v) => !mapped.has(v)),
    unlisted: [...mapped].filter((v) => !listed.includes(v)).sort(),
  };
}
