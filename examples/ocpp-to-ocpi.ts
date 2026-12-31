// Finds the OCPI `standard` and `format` of an OCPP connector type with the published JSON only.
// This is the usual direction for a CPO: the charging station reports its connector type over OCPP,
// and the CPO publishes it in OCPI Locations.
//
// It does not build an OCPI Connector. `power_type`, `max_voltage`, `max_amperage` and
// `max_electric_power` describe the installed EVSE: take them from its configuration, never from the
// ratings of a connector family, which are the limits of the interface.
//
// Copy this file: it imports nothing from OpenPlugDB. See docs/exports.md.
// Usage: bun examples/ocpp-to-ocpi.ts <2.0.1|2.1> <2.2.1|2.3.0> <type> [country] [family] [variant]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

type Inbound = 'identity' | 'default' | 'component' | 'candidate';
type Outbound = 'direct' | 'lossy' | 'conditional' | 'never';
interface Candidate {
  family: string;
  inbound: Inbound;
  outbound: Outbound;
  variants?: string[];
  context?: { countries?: string[]; regions?: string[] };
  note?: string;
}
interface Header {
  schemaVersion: string;
  datasetRevision: string;
}
/** The part of mappings.json that this example reads. */
export interface Mappings extends Header {
  systems: {
    system: string;
    values: { value: string; unmapped?: { reason: string }; candidates: Candidate[] }[];
  }[];
}
/** The part of connectors.json that this example reads. */
export interface Connectors extends Header {
  families: { id: string; variants: { id: string; role: string }[] }[];
}

const OCPP_VERSIONS = ['2.0.1', '2.1'] as const;
const OCPI_VERSIONS = ['2.2.1', '2.3.0'] as const;

export interface OcppConnector {
  /** Version of `connectorType`: the lists of the two versions differ. */
  ocppVersion: (typeof OCPP_VERSIONS)[number];
  /** Version to publish: a type can exist in one and not in the other. */
  ocpiVersion: (typeof OCPI_VERSIONS)[number];
  connectorType: string;
  country?: string;
  /** What you verified on the station, as OpenPlugDB ids, when the OCPP type is not enough. */
  verified?: { family: string; variant?: string };
}

export type Format = 'SOCKET' | 'CABLE';
/** A connector that the OCPP type can mean. Without `standard`, OCPI has no exact type for it. */
export interface Possible {
  family: string;
  variant: string;
  format: Format;
  standard?: string;
}

export type Conversion =
  /** The only case that can be published. `variants` has several ids when all of them agree. */
  | { status: 'converted'; standard: string; format: Format; family: string; variants: string[] }
  /** The OCPP type does not say which connector it is: verify it on the station. */
  | { status: 'unresolved'; possible: Possible[] }
  /**
   * The family is known, but this OCPI version has no exact type for it. `approximate` are values
   * for a person to judge, with their note: never publish one as if it were exact.
   */
  | {
      status: 'no_exact_standard';
      family: string;
      approximate: { value: string; outbound: Outbound; note?: string }[];
    }
  /** No family: `unknown_value` is not in the OCPP list, the other reasons come from the data. */
  | { status: 'unmapped'; reason: string };

/** Only the parts that a station has. */
const FORMAT: Record<string, Format> = { socket_outlet: 'SOCKET', vehicle_connector: 'CABLE' };

/** Both files must follow the contract this code was written for, and hold the same data. */
function checkFiles(mappings: Header, connectors: Header) {
  for (const [name, { schemaVersion }] of Object.entries({ mappings, connectors })) {
    if (!schemaVersion.startsWith('1.'))
      throw new Error(`${name}.json: unsupported schemaVersion ${schemaVersion}`);
  }
  if (!mappings.datasetRevision || mappings.datasetRevision !== connectors.datasetRevision)
    throw new Error('mappings.json and connectors.json have different revisions: download both');
}

export function ocppToOcpi(
  mappings: Mappings,
  connectors: Connectors,
  { ocppVersion, ocpiVersion, connectorType, country, verified }: OcppConnector,
): Conversion {
  checkFiles(mappings, connectors);
  const values = (system: string) => {
    const found = mappings.systems.find((s) => s.system === system);
    if (!found) throw new Error(`mappings.json has no system ${system}`);
    return found.values;
  };

  // 1. Read the OCPP type: every family it can mean in this country.
  const source = values(`ocpp-${ocppVersion}`).find((v) => v.value === connectorType);
  if (!source) return { status: 'unmapped', reason: 'unknown_value' };
  const candidates = source.candidates.filter(
    (c) => !country || !c.context?.countries || c.context.countries.includes(country),
  );
  if (candidates.length === 0)
    return { status: 'unmapped', reason: source.unmapped?.reason ?? 'not_in_this_country' };

  // 2. Every part of a station that it can mean, then what was verified on site.
  const parts = connectors.families.flatMap((f) =>
    f.variants.flatMap((v) => {
      const format = FORMAT[v.role];
      const listed = candidates.some(
        (c) => c.family === f.id && (!c.variants || c.variants.includes(v.id)),
      );
      return format && listed ? [{ family: f.id, variant: v.id, format }] : [];
    }),
  );
  const kept = verified
    ? parts.filter(
        (p) =>
          p.family === verified.family && (!verified.variant || p.variant === verified.variant),
      )
    : parts;
  if (verified && kept.length === 0)
    throw new Error(`${connectorType} cannot be ${verified.family} ${verified.variant ?? ''}`);

  // 3. The OCPI values of each part. Only a `direct` one, in a context that applies, is exact.
  const targets = values(`ocpi-${ocpiVersion}`).flatMap(({ value, candidates: all }) =>
    all.map((c) => ({ value, ...c })),
  );
  const of = (p: { family: string; variant: string }) =>
    targets.filter(
      (t) =>
        t.family === p.family &&
        t.outbound !== 'never' &&
        (!t.variants || t.variants.includes(p.variant)) &&
        (!t.context || (country !== undefined && t.context.countries?.includes(country))),
    );
  const possible = kept.map((p): Possible => {
    const exact = of(p).filter((t) => t.outbound === 'direct');
    return { ...p, ...(exact.length === 1 ? { standard: exact[0]!.value } : {}) };
  });

  // 4. One family, by the OCPP type itself or by verification.
  const families = [...new Set(candidates.map((c) => c.family))];
  const identified =
    verified !== undefined ||
    (families.length === 1 &&
      candidates.some((c) => c.inbound === 'identity' || c.inbound === 'default'));
  const [first] = possible;
  if (!identified || !first) return { status: 'unresolved', possible };

  // 5. All the parts that remain must lead to the same exact type and format.
  if (possible.every((p) => p.standard === undefined)) {
    const approximate = new Map(
      kept
        .flatMap(of)
        .map(({ value, outbound, note }) => [
          value,
          { value, outbound, ...(note === undefined ? {} : { note }) },
        ]),
    );
    return {
      status: 'no_exact_standard',
      family: first.family,
      approximate: [...approximate.values()],
    };
  }
  const { standard, format, family } = first;
  if (
    standard === undefined ||
    possible.some((p) => p.standard !== standard || p.format !== format)
  )
    return { status: 'unresolved', possible };
  return {
    status: 'converted',
    standard,
    format,
    family,
    variants: possible.map((p) => p.variant),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ocpp, ocpi, connectorType = '', country, family, variant] = process.argv.slice(2);
  const ocppVersion = OCPP_VERSIONS.find((v) => v === ocpp);
  const ocpiVersion = OCPI_VERSIONS.find((v) => v === ocpi);
  if (!ocppVersion || !ocpiVersion)
    throw new Error(`versions: OCPP ${OCPP_VERSIONS.join(', ')}; OCPI ${OCPI_VERSIONS.join(', ')}`);
  const read = (file: string) =>
    JSON.parse(readFileSync(new URL(`../dist-data/${file}`, import.meta.url), 'utf8'));
  const connector: OcppConnector = {
    ocppVersion,
    ocpiVersion,
    connectorType,
    ...(country ? { country } : {}),
    ...(family ? { verified: { family, ...(variant ? { variant } : {}) } } : {}),
  };
  console.log(
    JSON.stringify(ocppToOcpi(read('mappings.json'), read('connectors.json'), connector), null, 2),
  );
}
