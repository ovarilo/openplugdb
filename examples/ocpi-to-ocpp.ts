// Converts an OCPI 2.3.0 connector to OCPP 2.1 with the published JSON only.
// Copy this file: it imports nothing from OpenPlugDB. See docs/exports.md.
// Usage: bun examples/ocpi-to-ocpp.ts <standard> <SOCKET|CABLE> [country] [variant]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

type Inbound = 'identity' | 'default' | 'component' | 'candidate';
type Outbound = 'direct' | 'lossy' | 'conditional' | 'never';
interface Context {
  countries?: string[];
  regions?: string[];
}
interface Candidate {
  family: string;
  inbound: Inbound;
  outbound: Outbound;
  variants?: string[];
  context?: Context;
  note?: string;
}
interface Header {
  schemaVersion: string;
  datasetRevision: string;
}
/** The part of mappings.json that this example reads. */
export interface Mappings extends Header {
  systems: { system: string; values: { value: string; candidates: Candidate[] }[] }[];
}
/** The part of connectors.json that this example reads. */
export interface Connectors extends Header {
  families: {
    id: string;
    variants: { id: string; role: string; electricalProfiles: string[] }[];
    electricalProfiles: {
      id: string;
      current: { qualifier: string; value?: number; min?: number; max?: number } | null;
    }[];
  }[];
}

export interface OcpiConnector {
  standard: string;
  format: 'SOCKET' | 'CABLE';
  country?: string;
  /** OpenPlugDB variant id, when you know it from elsewhere. OCPI does not give it. */
  variant?: string;
}

interface Variant {
  id: string;
  /** Rated or maximum currents in amperes, from the data and not from the OCPI name. */
  currents: (number | null)[];
}
interface OcppValue {
  value: string;
  outbound: Outbound;
  note?: string;
}

export type Conversion =
  /** Not converted: keep the OCPI value and let a person or a rule of yours decide. */
  | { status: 'not_identified'; candidates: string[] }
  /**
   * The family is known, but several of its parts fit, possibly with different ratings. `ocpp` has
   * only the values that are right for all of them, and no current can be asserted.
   */
  | { status: 'ambiguous_variant'; family: string; variants: Variant[]; ocpp: OcppValue[] }
  /** One physical part. An empty `ocpp` means that OCPP has no value to write. */
  | { status: 'converted'; family: string; variant: Variant; ocpp: OcppValue[] };

const ROLE = { SOCKET: 'socket_outlet', CABLE: 'vehicle_connector' } as const;
const ORDER: Outbound[] = ['direct', 'conditional', 'lossy'];

/** Both files must follow the contract this code was written for, and hold the same data. */
function checkFiles(mappings: Header, connectors: Header) {
  for (const [name, { schemaVersion }] of Object.entries({ mappings, connectors })) {
    if (!schemaVersion.startsWith('1.'))
      throw new Error(`${name}.json: unsupported schemaVersion ${schemaVersion}`);
  }
  if (!mappings.datasetRevision || mappings.datasetRevision !== connectors.datasetRevision)
    throw new Error('mappings.json and connectors.json have different revisions: download both');
}

export function ocpiToOcpp(
  mappings: Mappings,
  connectors: Connectors,
  { standard, format, country, variant: known }: OcpiConnector,
): Conversion {
  checkFiles(mappings, connectors);
  const values = (system: string) =>
    mappings.systems.find((s) => s.system === system)?.values ?? [];
  const isPossible = (c: Candidate) =>
    !country || !c.context?.countries || c.context.countries.includes(country);

  // 1. Read: drop the candidates ruled out by the country, then require a single family.
  const candidates = (
    values('ocpi-2.3.0').find((v) => v.value === standard)?.candidates ?? []
  ).filter(isPossible);
  const families = [...new Set(candidates.map((c) => c.family))];
  const identified = candidates.some((c) => c.inbound === 'identity' || c.inbound === 'default');
  const family = connectors.families.find((f) => f.id === families[0]);

  // 2. Keep every part that the value and the OCPI format allow, approximate matches included:
  //    knowing the family is not knowing the part, nor its rating.
  const parts = (family?.variants ?? []).filter(
    (v) =>
      v.role === ROLE[format] &&
      (!known || v.id === known) &&
      candidates.some((c) => !c.variants || c.variants.includes(v.id)),
  );
  if (!identified || families.length !== 1 || !family || parts.length === 0)
    return { status: 'not_identified', candidates: families };

  // 3. Write: values that are right for all these parts, never a deprecated one. A value with a
  //    context is only right in that context, which has to be known.
  const ocpp = values('ocpp-2.1')
    .flatMap(({ value, candidates: all }) => all.map((c) => ({ value, ...c })))
    .filter((c) => c.family === family.id && c.outbound !== 'never')
    .filter((c) => !c.context || (country && c.context.countries?.includes(country)))
    .filter((c) => parts.every((p) => !c.variants || c.variants.includes(p.id)))
    .sort((a, b) => ORDER.indexOf(a.outbound) - ORDER.indexOf(b.outbound))
    .map(({ value, outbound, note }) => ({
      value,
      outbound,
      ...(note === undefined ? {} : { note }),
    }));
  const variants = parts.map((part) => ({
    id: part.id,
    currents: family.electricalProfiles
      .filter((p) => part.electricalProfiles.includes(p.id))
      .map((p) => p.current?.value ?? p.current?.max ?? null),
  }));
  const [variant, ...others] = variants;
  return variant && others.length === 0
    ? { status: 'converted', family: family.id, variant, ocpp }
    : { status: 'ambiguous_variant', family: family.id, variants, ocpp };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [standard = '', format = 'CABLE', country, variant] = process.argv.slice(2);
  const read = (file: string) =>
    JSON.parse(readFileSync(new URL(`../dist-data/${file}`, import.meta.url), 'utf8'));
  const connector: OcpiConnector = {
    standard,
    format: format === 'SOCKET' ? 'SOCKET' : 'CABLE',
    ...(country ? { country } : {}),
    ...(variant ? { variant } : {}),
  };
  console.log(
    JSON.stringify(ocpiToOcpp(read('mappings.json'), read('connectors.json'), connector), null, 2),
  );
}
