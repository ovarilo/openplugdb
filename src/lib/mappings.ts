// Conversion rules between external values and connector families, in both
// directions. See docs/data-model.md, "Reading and writing external values".
import type { Dataset } from './dataset.ts';
import type { MappingContext, MappingEntry, Vocabulary, VocabularyValue } from './model.ts';

/**
 * What reading the value says about the family:
 * - `identity`: the value alone identifies it;
 * - `default`: the value is defined as this family, but other families use it in their own
 *   `context`, so it identifies the family only once that context is ruled out;
 * - `component`: the value names several connectors at once, this one among them;
 * - `candidate`: a possible family, never an identification.
 */
export type Inbound = 'identity' | 'default' | 'component' | 'candidate';

/**
 * Whether the value may be written for the family:
 * - `direct`: yes;
 * - `lossy`: yes, but it says less than the family;
 * - `conditional`: only when the note, and every component of a composite value, holds;
 * - `never`: the external system has deprecated the value.
 */
export type Outbound = 'direct' | 'lossy' | 'conditional' | 'never';

export interface DirectedMapping extends MappingEntry {
  inbound: Inbound;
  outbound: Outbound;
}

export interface Candidate extends Omit<DirectedMapping, 'value'> {
  family: string;
}

export interface IndexedValue extends VocabularyValue {
  /** Whether mappings/<system>.json lists the value (always true in a closed vocabulary). */
  listed: boolean;
  candidates: Candidate[];
}

export interface IndexedSystem extends Omit<Vocabulary, 'values'> {
  values: IndexedValue[];
}

const identifies = (m: MappingEntry) => m.match === 'exact' || m.match === 'narrower';

function inboundOf(
  entry: MappingEntry,
  value: VocabularyValue | undefined,
  otherFamilies: MappingEntry[],
): Inbound {
  if (value?.composite) return 'component';
  if (!identifies(entry)) return 'candidate';
  if (otherFamilies.length === 0) return 'identity';
  return otherFamilies.every((m) => !identifies(m) && m.context) ? 'default' : 'candidate';
}

function outboundOf(entry: MappingEntry, value: VocabularyValue | undefined): Outbound {
  if (value?.deprecated) return 'never';
  if (value?.composite) return 'conditional';
  if (entry.match === 'exact') return 'direct';
  return entry.match === 'broader' ? 'lossy' : 'conditional';
}

/** Every external value with the families that list it: listed values first, in vocabulary order. */
export function mappingIndex(dataset: Dataset): IndexedSystem[] {
  const families = dataset.families.map((l) => l.family);
  return dataset.vocabularies.map((vocabulary) => {
    const { system } = vocabulary;
    const entries = families.flatMap((f) =>
      f.mappings[system].map((entry) => ({ family: f.id, entry })),
    );
    const listed = new Set(vocabulary.values.map((v) => v.value));
    const unlisted = [...new Set(entries.map((e) => e.entry.value))]
      .filter((value) => !listed.has(value))
      .sort();
    const values: VocabularyValue[] = [
      ...vocabulary.values,
      ...unlisted.map((value) => ({ value })),
    ];
    return {
      ...vocabulary,
      values: values.map((value) => {
        const users = entries.filter((e) => e.entry.value === value.value);
        return {
          ...value,
          listed: listed.has(value.value),
          candidates: users.map(({ family, entry }) => {
            const others = users.filter((u) => u.family !== family).map((u) => u.entry);
            const { value: _value, match, ...rest } = entry;
            return {
              family,
              match,
              inbound: inboundOf(entry, value, others),
              outbound: outboundOf(entry, value),
              ...rest,
            };
          }),
        };
      }),
    };
  });
}

/** Where the connector is. The more is given, the fewer candidates remain. */
export interface Place {
  /** ISO 3166-1 alpha-2 code. */
  country?: string;
  region?: string;
}

/** false: ruled out by the place; undefined: the place given does not decide. */
function inContext(context: MappingContext | undefined, place: Place): boolean | undefined {
  if (!context) return true;
  const checks = [
    context.countries && place.country ? context.countries.includes(place.country) : undefined,
    context.regions && place.region ? context.regions.includes(place.region) : undefined,
  ];
  if (checks.includes(true)) return true;
  return checks.includes(false) ? false : undefined;
}

export type Reading =
  /** The value is in no list: neither known nor refused. */
  | { status: 'unknown_value'; candidates: [] }
  /** Zero candidates. `reason` is absent only when the place rules out every candidate. */
  | { status: 'unmapped'; reason?: VocabularyValue['unmapped']; candidates: [] }
  /**
   * One family. `variants` are all the parts that the value can mean, approximate matches included,
   * and `exactVariants` only those it is defined as: a part outside them stays possible. Each is
   * absent when it covers the whole family.
   */
  | {
      status: 'identified';
      family: string;
      variants?: string[];
      exactVariants?: string[];
      candidates: Candidate[];
    }
  /** All the candidates together. */
  | { status: 'composite'; candidates: Candidate[] }
  /** One or several possible families: the caller decides, or keeps the value as is. */
  | { status: 'candidates'; candidates: Candidate[] };

/** Variants named by the entries; undefined as soon as one of them is for the whole family. */
const variantsOf = (entries: Candidate[]): string[] | undefined =>
  entries.some((c) => !c.variants)
    ? undefined
    : [...new Set(entries.flatMap((c) => c.variants ?? []))];

/** Reads an external value. Never picks a family among several, nor from an approximate match. */
export function readValue(system: IndexedSystem, value: string, place: Place = {}): Reading {
  const found = system.values.find((v) => v.value === value);
  if (!found) return { status: 'unknown_value', candidates: [] };
  const candidates = found.candidates.filter((c) => inContext(c.context, place) !== false);
  if (candidates.length === 0) {
    return found.unmapped
      ? { status: 'unmapped', reason: found.unmapped, candidates: [] }
      : { status: 'unmapped', candidates: [] };
  }
  if (found.composite) return { status: 'composite', candidates };

  const own = candidates.filter((c) => c.inbound === 'identity' || c.inbound === 'default');
  const family = own[0]?.family;
  if (family === undefined || candidates.some((c) => c.family !== family))
    return { status: 'candidates', candidates };
  const variants = variantsOf(candidates);
  const exactVariants = variantsOf(own);
  return {
    status: 'identified',
    family,
    ...(variants ? { variants } : {}),
    ...(exactVariants ? { exactVariants } : {}),
    candidates,
  };
}

const WRITING_ORDER: Outbound[] = ['direct', 'conditional', 'lossy'];

export interface Writing extends Candidate {
  value: string;
  /**
   * What is missing to know that the value applies: the variant or the place of the connector.
   * Not empty: `outbound` is `conditional`, whatever the mapping says.
   */
  requires: ('variant' | 'place')[];
}

/**
 * Values that can stand for a family, or for one of its variants, best first. Deprecated values are
 * left out. Only `direct` ones are safe to write automatically: a value limited to some variants or
 * to a place is `conditional` until that variant or place is given.
 */
export function writeValues(
  system: IndexedSystem,
  connector: { family: string; variant?: string },
  place: Place = {},
): Writing[] {
  const { family, variant } = connector;
  return system.values
    .flatMap(({ value, candidates }) => candidates.map((c) => ({ value, ...c })))
    .filter(
      (c) =>
        c.family === family &&
        c.outbound !== 'never' &&
        (!variant || !c.variants || c.variants.includes(variant)) &&
        inContext(c.context, place) !== false,
    )
    .map((c): Writing => {
      const requires: Writing['requires'] = [];
      if (c.variants && !variant) requires.push('variant');
      if (inContext(c.context, place) === undefined) requires.push('place');
      return { ...c, outbound: requires.length > 0 ? 'conditional' : c.outbound, requires };
    })
    .sort((a, b) => WRITING_ORDER.indexOf(a.outbound) - WRITING_ORDER.indexOf(b.outbound));
}

/**
 * Rules between vocabularies and families: a listed value without any family says why, and a value
 * identifies at most one family, the others being approximate and limited to a context.
 */
export function validateMappings(dataset: Dataset): string[] {
  const issues: string[] = [];
  for (const { system, values } of mappingIndex(dataset)) {
    for (const v of values) {
      const at = `mappings/${system}.json: '${v.value}'`;
      if (v.listed && v.candidates.length === 0 && !v.unmapped)
        issues.push(`${at} is listed by no family: add 'unmapped' with its reason`);
      if (v.candidates.length > 0 && v.unmapped)
        issues.push(`${at} is marked 'unmapped' but listed by '${v.candidates[0]!.family}'`);
      if (
        v.composite &&
        v.candidates.length > 0 &&
        new Set(v.candidates.map((c) => c.family)).size < 2
      )
        issues.push(`${at} is composite but has a single component`);
      const unsafe = v.candidates.filter(
        (c) => c.inbound === 'candidate' && identifies({ value: v.value, ...c }),
      );
      for (const c of unsafe) {
        issues.push(
          `${at} is '${c.match}' for '${c.family}', but other families list it: they must be 'partial' or 'broader' and have a 'context'`,
        );
      }
    }
  }
  return issues;
}
