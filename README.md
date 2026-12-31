# OpenPlugDB

An open, international and static reference of electrical plugs and connectors: EV charging,
domestic, industrial and appliance couplers.

OpenPlugDB is two products built from the same sources:

1. **A dataset**: one versioned JSON file per connector family, validated by a JSON Schema and
   exported to `connectors.json`, `mappings.json` and `connectors.csv`.
2. **A static website** to browse, search and filter connectors, with their physical variants,
   electrical ratings, mating-face drawings, standards, sources and external mappings.

No backend, no database, no external service. Target site: <https://openplugdb.org>.

## What is in the dataset

The dataset covers 63 families: current and historical EV charging connectors, the domestic plug
types A to O, NEMA power outlets, and representative industrial and appliance couplers. Every
connector code of OCPI 2.3.0 is mapped, three of them only approximately (`DOMESTIC_C`,
`DOMESTIC_D` and `TESLA_S`).

| Family                                        | Category   | Status     |
| --------------------------------------------- | ---------- | ---------- |
| IEC 62196 Type 1 (SAE J1772)                  | ev         | partial    |
| IEC 62196 Type 2                              | ev         | verified   |
| CCS Combo 1                                   | ev         | partial    |
| CCS Combo 2                                   | ev         | partial    |
| CHAdeMO                                       | ev         | partial    |
| GB/T 20234.2 AC                               | ev         | partial    |
| GB/T 20234.3 DC                               | ev         | partial    |
| MCS (Megawatt Charging System)                | ev         | incomplete |
| SAE J3400 (NACS)                              | ev         | partial    |
| IEC 62196 Type 3A                             | ev         | partial    |
| IEC 62196 Type 3C                             | ev         | partial    |
| ChaoJi (GB/T 20234.4, IEC configuration GG)   | ev         | partial    |
| Tesla Roadster connector                      | ev         | incomplete |
| Pantograph, top-down (SAE J3105-1, OppCharge) | ev         | partial    |
| Pantograph, bottom-up (SAE J3105-2)           | ev         | partial    |
| Avcon (SAE J1772, 2001)                       | ev         | incomplete |
| SAE J1773 inductive paddle (Magne Charge)     | ev         | partial    |
| IEC 62196-6 light EV DC coupler (Type 6)      | ev         | partial    |
| LECCS (IS 17017-2-7, Type 7)                  | ev         | partial    |
| NEMA 1-15 (Type A)                            | domestic   | partial    |
| NEMA 5-15 (Type B)                            | domestic   | partial    |
| Europlug (CEE 7/16, EN 50075, Type C)         | domestic   | partial    |
| BS 546 5 A (Type D)                           | domestic   | partial    |
| Type E (CEE 7/5, CEE 7/6)                     | domestic   | partial    |
| Schuko (CEE 7/3, CEE 7/4, CEE 7/7, Type F)    | domestic   | partial    |
| BS 1363 (Type G)                              | domestic   | partial    |
| SI 32 (Israel, Type H)                        | domestic   | partial    |
| AS/NZS 3112 (Type I)                          | domestic   | partial    |
| SN 441011 (Type J, Swiss T12/T13 and T23)     | domestic   | partial    |
| Danish plug and socket (Type K)               | domestic   | partial    |
| CEI 23-50 (Type L, Italian 10 A and 16 A)     | domestic   | partial    |
| BS 546 15 A / SANS 164-1 (Type M)             | domestic   | partial    |
| IEC 60906-1 / NBR 14136 (Type N)              | domestic   | partial    |
| TIS 166-2549 (Type O, Thai plug)              | domestic   | verified   |
| NEMA 5-20                                     | domestic   | partial    |
| NEMA 6-15                                     | domestic   | partial    |
| NEMA 6-20                                     | domestic   | partial    |
| NEMA 6-30                                     | domestic   | partial    |
| NEMA 6-50                                     | domestic   | partial    |
| NEMA 10-30                                    | domestic   | partial    |
| NEMA 10-50                                    | domestic   | partial    |
| NEMA 14-30                                    | domestic   | partial    |
| NEMA 14-50                                    | domestic   | partial    |
| NEMA TT-30                                    | domestic   | partial    |
| SN 441011 three-phase (Swiss T15 and T25)     | domestic   | partial    |
| IRAM 2073 (Type I, Argentina)                 | domestic   | partial    |
| GB 1002 / GB 2099.1 (Type I, China)           | domestic   | partial    |
| JIS C 8303 (Japan, Types A and B)             | domestic   | partial    |
| IEC 60309 16 A 2P+E 6h (blue)                 | industrial | partial    |
| IEC 60309 16 A 3P+N+E 6h (red)                | industrial | partial    |
| IEC 60309 32 A 3P+N+E 6h (red)                | industrial | partial    |
| IEC 60309 63 A 3P+N+E 6h (red)                | industrial | partial    |
| IEC 60309 125 A 3P+N+E 6h (red)               | industrial | partial    |
| IEC 60309 32 A 2P+E 6h (blue)                 | industrial | partial    |
| AS/NZS 3123 32 A 5-pin (three-phase)          | industrial | partial    |
| NEMA L5-30                                    | industrial | partial    |
| NEMA L6-30                                    | industrial | partial    |
| NEMA L14-30                                   | industrial | partial    |
| IEC 60320 C13/C14                             | appliance  | partial    |
| IEC 60320 C5/C6                               | appliance  | partial    |
| IEC 60320 C7/C8                               | appliance  | partial    |
| IEC 60320 C15/C16                             | appliance  | partial    |
| IEC 60320 C19/C20                             | appliance  | partial    |

`partial` and `incomplete` families are published with their gaps listed in `verification.notes`
and on their page. 73 mating-face drawings are published under `public/images/connectors/`, and 21
UI icons under `public/images/icons/` (8 vendored from EVicons, 13 OpenPlugDB extensions); the
other faces wait for a source that shows them.

## Quick start

Tool versions are pinned in [`mise.toml`](mise.toml) (Node, Bun).

```sh
mise install          # Node 24 and Bun
bun install           # dependencies
bun run dev           # site on http://localhost:4321
```

| Command                | What it does                                                                      |
| ---------------------- | --------------------------------------------------------------------------------- |
| `bun run validate`     | JSON Schema, identifiers, cross references, mappings, SVG files, electrical rules |
| `bun run report`       | mapping coverage, missing primary sources and drawings, as Markdown               |
| `bun run export`       | regenerates `dist-data/` and `schemas/export/`                                    |
| `bun run export:check` | fails if those files do not match their sources                                   |
| `bun run test`         | unit tests (Vite+ / Vitest)                                                       |
| `bun run lint`         | Oxlint through Vite+                                                              |
| `bun run fmt`          | Oxfmt through Vite+ (`fmt:check` in CI)                                           |
| `bun run check`        | Astro and TypeScript diagnostics                                                  |
| `bun run build`        | export, static build to `dist/`, Pagefind search index                            |
| `bun run site:check`   | checks the published documents against the published schemas, after a build       |
| `bun run preview`      | serves `dist/` locally                                                            |
| `bun run ci`           | everything the CI runs, in order                                                  |

Search on the home page uses Pagefind, whose index only exists after `bun run build`; with
`bun run dev` the search box falls back to the catalog filter.

## Repository layout

```text
data/<category>/<id>.json   source of truth, one file per connector family
schemas/                    JSON Schemas (connector family, external vocabulary; export/ is generated)
mappings/                   external vocabularies: OCPI, Open Charge Map, OSM, DATEX II, OICP, eMIP,
                            OCPP, IRVE, AFDC, NOBIL, Google Places, TomTom, HERE
public/images/connectors/   SVG drawings, one folder per family
public/images/icons/        UI icons: evicons/ (vendored, MIT) and evicons-extension/ (ours)
dist-data/                  generated exports, committed and checked in CI
scripts/                    validate.ts, export.ts, sync-evicons.ts (CLI entry points)
src/lib/                    model, loader, validation rules, exports (shared by scripts and site)
src/pages, src/components   Astro site
examples/                   OCPP to OCPI and OCPI to OCPP, using the published files only
tests/                      unit tests
docs/                       data model, validation, exports, drawings, provenance, licensing
```

## Documentation

- [Data model](docs/data-model.md)
- [Validation and generation](docs/validation.md)
- [Exports, versions and conversion examples](docs/exports.md)
- [Drawings and orientation convention](docs/svg.md)
- [Data provenance policy](docs/provenance.md)
- [Licensing policy](docs/licensing.md)
- [Deployment on GitHub Pages](docs/deployment.md)
- [Contributing](CONTRIBUTING.md)

## Licenses

| Content                                        | License                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Code (site, scripts, schemas)                  | [MIT](LICENSE)                                                                            |
| Data (`data/`, `mappings/`, `dist-data/`)      | [CC0-1.0](LICENSES/CC0-1.0.txt)                                                           |
| Drawings (`public/images/connectors/`)         | per file, see each `visuals[].license`; originals are [CC-BY-4.0](LICENSES/CC-BY-4.0.txt) |
| EVicons icons (`public/images/icons/evicons/`) | MIT, Copyright (c) 2026 Landolsi Digital, see the `LICENSE` file shipped with them        |

The reasoning, and what is not imported for license reasons, is in [docs/licensing.md](docs/licensing.md).

## Disclaimer

OpenPlugDB describes connector interfaces as defined by standards. A rating is the maximum the
interface is designed for, not the power available at a given socket or charging station. Parts
that fit together physically are not necessarily electrically compatible. The data is informative
and provided without warranty; always check the equipment rating and local regulations.

## Roadmap

Next steps for later iterations, in rough priority order:

- Review the IEC 62196-3:2026 ratings for CCS2 (configuration FF tables and Annex AA) and model
  liquid-cooled profiles.
- Confirm and draw the remaining faces: CCS2 and Type 1 vehicle connectors, the CEE 7/4 plug, the
  IEC 60309 plug and appliance-inlet faces.
- Source the CHAdeMO and MCS contact layouts (contacts are `null` today).
- Record proximity-pilot resistor coding once the IEC 61851-1 table is reviewed.
- Draw the faces of the families added without a drawing (Type 3, ChaoJi, NEMA, IEC 60309 32 A
  and above, IEC 60320).
- Add families: e-bike connectors (RoPD, Bosch, Shimano), other AS/NZS 3123 sizes and more NEMA
  locking configurations.
- Publish tagged releases of the dataset.
