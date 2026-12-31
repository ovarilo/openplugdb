// Converts an OCPI 2.3.0 connector to OCPP 2.1 with the published JSON only.
// Copy this file: it imports nothing from OpenPlugDB. See docs/exports.md.
// Usage: bun examples/ocpi-to-ocpp.ts <standard> <SOCKET|CABLE> [country]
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
/** The part of mappings.json that this example reads. */
export interface Mappings {
  schemaVersion: string;
  systems: { system: string; values: { value: string; candidates: Candidate[] }[] }[];
}
/** The part of connectors.json that this example reads. */
export interface Connectors {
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
}

export type Conversion =
  /** Not converted: keep the OCPI value and let a person or a rule of yours decide. */
  | { status: 'not_identified'; candidates: string[] }
  | {
      status: 'converted';
      family: string;
      variant: string;
      /** Rated or maximum currents in amperes, from the data and not from the OCPI name. */
      currents: (number | null)[];
      /** OCPP values, best first. An empty list means that OCPP has no value to write. */
      ocpp: { value: string; outbound: Outbound; note?: string }[];
    };

const ROLE = { SOCKET: 'socket_outlet', CABLE: 'vehicle_connector' } as const;
const ORDER: Outbound[] = ['direct', 'conditional', 'lossy'];

export function ocpiToOcpp(
  mappings: Mappings,
  connectors: Connectors,
  { standard, format, country }: OcpiConnector,
): Conversion {
  if (!mappings.schemaVersion.startsWith('1.'))
    throw new Error(`unsupported schemaVersion ${mappings.schemaVersion}`);
  const values = (system: string) =>
    mappings.systems.find((s) => s.system === system)?.values ?? [];

  // 1. Read: drop the candidates ruled out by the country, then require a single family.
  const candidates = (
    values('ocpi-2.3.0').find((v) => v.value === standard)?.candidates ?? []
  ).filter((c) => !country || !c.context?.countries || c.context.countries.includes(country));
  const families = [...new Set(candidates.map((c) => c.family))];
  const identified = candidates.filter((c) => c.inbound === 'identity' || c.inbound === 'default');
  const family = connectors.families.find((f) => f.id === families[0]);

  // 2. The OCPI format tells the physical part, among those the value stands for.
  const variant = family?.variants.find(
    (v) =>
      v.role === ROLE[format] && identified.some((c) => !c.variants || c.variants.includes(v.id)),
  );
  if (families.length !== 1 || !family || !variant)
    return { status: 'not_identified', candidates: families };

  // 3. Write: values of the same part, never a deprecated one.
  const ocpp = values('ocpp-2.1')
    .flatMap(({ value, candidates: all }) => all.map((c) => ({ value, ...c })))
    .filter((c) => c.family === family.id && c.outbound !== 'never')
    .filter((c) => !c.variants || c.variants.includes(variant.id))
    .sort((a, b) => ORDER.indexOf(a.outbound) - ORDER.indexOf(b.outbound))
    .map(({ value, outbound, note }) => ({
      value,
      outbound,
      ...(note === undefined ? {} : { note }),
    }));
  const currents = family.electricalProfiles
    .filter((p) => variant.electricalProfiles.includes(p.id))
    .map((p) => p.current?.value ?? p.current?.max ?? null);
  return { status: 'converted', family: family.id, variant: variant.id, currents, ocpp };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [standard = '', format = 'CABLE', country] = process.argv.slice(2);
  const read = (file: string) =>
    JSON.parse(readFileSync(new URL(`../dist-data/${file}`, import.meta.url), 'utf8'));
  const connector: OcpiConnector = {
    standard,
    format: format === 'SOCKET' ? 'SOCKET' : 'CABLE',
    ...(country ? { country } : {}),
  };
  console.log(
    JSON.stringify(ocpiToOcpp(read('mappings.json'), read('connectors.json'), connector), null, 2),
  );
}
