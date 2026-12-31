# Data model

Each connector family is one JSON file, `data/<category>/<id>.json`, validated by
[`schemas/connector-family.schema.json`](../schemas/connector-family.schema.json) (JSON Schema
draft 2020-12). The file name must equal the `id`, and the directory must equal the `category`.

The five concepts of the model are logical boundaries inside that single file. One file per family
keeps every connector independently editable, without a join across files.

```text
ConnectorFamily
├── standards[]           referenced standards with their editions
├── relations[]           links to other families (extends, derived_from, superseded_by, related)
├── variants[]            ConnectorVariant: one physical part per role
│   ├── contacts[]        position id, label, gender, optional form
│   ├── electricalProfiles   ids of the profiles this variant supports
│   ├── matesWith[]       counterparts, possibly in another family
│   └── visuals[]         VisualAsset: SVG files
├── electricalProfiles[]  ElectricalProfile: shared by variants, referenced by id
├── mappings              ReferencesAndMappings: OCPI, Open Charge Map, OSM, DATEX II, OICP, eMIP, OCPP, IRVE, AFDC, NOBIL, Google Places, TomTom, HERE
├── sources[]             cited documents, referenced by id
└── verification          status, last verification date, known gaps
```

## Unknown versus not applicable

| Situation                          | JSON                         | CSV        |
| ---------------------------------- | ---------------------------- | ---------- |
| Value documented                   | the value                    | the value  |
| Unknown: not documented in sources | `null` (the key is required) | `unknown`  |
| Not applicable                     | the key is absent            | empty cell |

The schema enforces this: unknown-able keys are required and nullable, and not-applicable keys are
forbidden where they cannot apply (a DC profile cannot have `phases` or `frequencyHz`; an AC
profile must have them, possibly `null`). An unknown value is never a validation error.

## ConnectorFamily

| Field                     | Notes                                                                    |
| ------------------------- | ------------------------------------------------------------------------ |
| `id`                      | stable kebab-case OpenPlugDB identifier, independent from standards      |
| `name`, `aliases`         | canonical name and other names (trade names, letters, short names)       |
| `category`, `subcategory` | `ev`, `domestic`, `industrial`, `appliance`; free kebab-case subcategory |
| `status`                  | `current`, `discontinued`, `obsolete`, `unknown`                         |
| `regions`, `countries`    | broad regions and ISO 3166-1 alpha-2 codes, both optional (empty lists)  |
| `standards[]`             | `designation` (e.g. `IEC 62196-2`), `edition` (or `null`), `scope`       |

## ConnectorVariant

A variant is one physical part. **Role and contact gender are independent**:

- `role`: `plug`, `socket_outlet`, `cable_connector`, `vehicle_connector`, `vehicle_inlet`,
  `appliance_inlet`, `appliance_outlet`.
- `contactGender`: `male`, `female`, `mixed`, `unknown`. A CEE 7/7 plug is a `plug` with `mixed`
  contacts (male pins, female earth hole); a GB/T vehicle inlet would be an inlet with female contacts.
- `contacts[]`: each contact has a stable position `id` (`L1`, `PE`, `DC+`…), a `label`, a `gender`
  (`male`, `female`, `sexless` for surface contacts such as Schuko earthing clips, or `unknown` when the
  contact is documented but not its gender) and an optional `form`. `null` when the contact set is not documented, an empty list for an inductive part, which
  has no contacts.
- `matesWith[]`: counterparts this part physically mates with. Each relation is stored **once**, in
  one direction; the reverse is derived (`matedBy` in the JSON export). Relations can cross families
  (CCS2 inlet ↔ Type 2 vehicle connector). Mating is physical only: it says nothing about electrical
  compatibility. `compatibility: "physical_only"` marks the matings whose sources warn against the use or
  report the fit only (e.g. reversed polarity). When the key is absent, compatibility was not assessed;
  it never means that the use is safe.

## ElectricalProfile

A family can have several profiles (AC single-phase, AC three-phase, DC, or one per rating system).
Profiles are declared once per family and referenced by the variants that support them.

| Field                         | Notes                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `currentType`, `supply`       | `ac`/`dc`; `single_phase`, `split_phase`, `three_phase`, `dc`                                                                                                                                                                                                                                                         |
| `phases`, `frequencyHz`       | required for AC (nullable), forbidden for DC                                                                                                                                                                                                                                                                          |
| `neutral`, `protectiveEarth`  | booleans or `null`                                                                                                                                                                                                                                                                                                    |
| `voltage`                     | rating of the accessory, not the nominal supply voltage (125 V, not 120 V), which goes in `conditions`; `qualifier` (`rated`, `max`, `range`), `value` or `min`/`max`, `reference` (`line_to_neutral`, `line_to_line`, `pole_to_pole` for a single-phase rating whose second pole can be a line or the neutral, `dc`) |
| `current`                     | same qualifiers, in amperes                                                                                                                                                                                                                                                                                           |
| `maxPowerKw`                  | only when a cited source states it, with its own `sourceRefs`; never computed                                                                                                                                                                                                                                         |
| `cooling`                     | only when the rating depends on cooling                                                                                                                                                                                                                                                                               |
| `contactFunctions`            | contact id → function under this profile (`line`, `neutral`, `line_or_neutral` for an unpolarised or unassigned pole, `protective_earth`, `control_pilot`, `proximity_pilot`, `dc_positive`, `dc_negative`, `communication`)                                                                                          |
| `standardRef`, `jurisdiction` | the standard defining the values, in the edition actually read when it differs from the current one (both are then in `standards[]`), and the rating system when it varies by region (`IEC`, `UL/CSA`, `NEMA`)                                                                                                        |
| `sourceRefs`, `confidence`    | sources backing this profile and a `high`/`medium`/`low` confidence                                                                                                                                                                                                                                                   |

Contact functions belong to the profile, not to the contact, because the same pin can change role:
the two power contacts of SAE J3400 carry DC+/DC− in DC and L1/L2 in AC.

A rating is the capability of the interface. It is never the power available at an installation,
and no single power figure is attached to a connector type.

## VisualAsset

See [svg.md](svg.md). Each visual declares `kind`, `file`, `title`, `orientation`, `accuracy`,
`provenance`, `author`, `license`, and optionally `sourceUrl` and `basedOn` (source ids it was
checked against).

`file` is relative to `public/images/`:

| Visual                        | `file`                               | Rules                                           |
| ----------------------------- | ------------------------------------ | ----------------------------------------------- |
| drawing (every kind but icon) | `connectors/<family-id>/<name>.svg`  | in the folder of its own family                 |
| vendored EVicons icon         | `icons/evicons/<name>.svg`           | `kind: icon`, `third_party`, `MIT`, `sourceUrl` |
| OpenPlugDB extension icon     | `icons/evicons-extension/<name>.svg` | `kind: icon`                                    |

A `kind: icon` file must live under `icons/`; any other kind under `connectors/<family-id>/`.

## ReferencesAndMappings

`mappings` has one list per external system. An empty list means the system has no equivalent value.
Each entry gives the external `value`, a `match` (`exact`, `broader`, `narrower`, `partial`), an
optional `variants` restriction, an optional `context` and a `note`. Allowed values live in `mappings/<system>.json`:

| System                 | Vocabulary                                                         | Unknown values                                       |
| ---------------------- | ------------------------------------------------------------------ | ---------------------------------------------------- |
| `ocpi-2.1.1`           | closed enum                                                        | rejected                                             |
| `ocpi-2.2.1`           | closed enum                                                        | rejected                                             |
| `ocpi-2.3.0`           | open enum                                                          | accepted (OCPI 2.3.0 made ConnectorType an OpenEnum) |
| `openchargemap`        | closed list                                                        | rejected                                             |
| `openstreetmap`        | curated subset of documented `socket:*` keys                       | rejected: add the documented key first               |
| `datex2-3`             | closed list, `EnergyInfrastructure` namespace, versions 3.2 to 3.7 | rejected                                             |
| `datex2-afir-3.7`      | closed list, `AfirEnergyInfrastructure` namespace                  | rejected                                             |
| `oicp-2.3`             | closed list                                                        | rejected                                             |
| `emip-0.7.4`           | closed list, `ConnectorTypeValue`                                  | rejected                                             |
| `emip-0.7.4-footprint` | closed list, `ConnectorTypeFootprint`                              | rejected                                             |
| `ocpp-2.0.1`           | closed enum                                                        | rejected                                             |
| `ocpp-2.1`             | open list of predefined strings                                    | accepted                                             |
| `irve-2.3.0`           | closed list, names of the boolean `prise_type_*` columns           | rejected                                             |
| `afdc`                 | closed list, `ev_connector_type`                                   | rejected                                             |
| `nobil`                | closed list, connector attribute (type 4)                          | rejected                                             |
| `google-places`        | closed enum, `EVConnectorType`                                     | rejected                                             |
| `tomtom`               | closed list                                                        | rejected                                             |
| `here`                 | closed list, deprecated ids included                               | rejected                                             |

`match` compares the external value with the family (or the listed variants): `broader` when the value
covers more than the family, `narrower` when it covers only part of its use, such as one voltage.
`exact` means that the value identifies the same physical interface. It does not import the ratings
that the external name suggests: ratings always come from `electricalProfiles`.

**63 A and 64.** OCPI (`IEC_60309_2_three_64`), DATEX II (`iec60309x2three64`) and eMIP (`36`, and
`30` in the footprint list) name a 64 A size of the red IEC 60309 connector. The reviewed sources
only have 16, 32, 63 and 125 A sizes, so these values are aliases of `iec-60309-63a-3p-n-e-6h`,
mapped as `exact` with a note. When importing, read the rating as 63 A; when exporting, write the
external value unchanged. `tests/coverage.test.ts` checks both directions.

### Reading and writing external values

`match` describes the relation; reading a value and writing one follow different rules. The JSON export
states both on every mapping, derived by `src/lib/mappings.ts` from `match`, `context` and the vocabulary:

| `inbound`   | Reading the external value                                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `identity`  | identifies the family, or the listed variants (`exact` or `narrower`, and no other family lists the value)                 |
| `default`   | defined as this family, but other families use it in their own `context`: identifies it only where no such context applies |
| `component` | the value names several connectors at once (`composite`), and this is one of them                                          |
| `candidate` | a possible family, never an identification, even when it is the only one                                                   |

| `outbound`    | Writing the external value                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `direct`      | use it (`exact`)                                                                                 |
| `lossy`       | allowed, but information is lost (`broader`)                                                     |
| `conditional` | only if the `note` holds (`narrower`, `partial`), or if every component is present (`composite`) |
| `never`       | the external system has deprecated the value                                                     |

These describe the mapping alone. An entry with `variants` or `context` is `direct` only for those variants and
places: `writeValues` returns it as `conditional`, with what it `requires`, until they are known.

A `narrower` value also says more than the family (one voltage, one phase count): keep it when reading.

`context` limits an entry to `countries` or `regions`. OCPI defines `DOMESTIC_A` as NEMA 1-15. JIS C 8303 is also a type A connector, so that family
lists the value as `partial` with `"countries": ["JP"]`. The
context comes from the scope of the national standard, or from the documentation of the external system.

`readValue(system, value, place)` applies these rules and always returns one of these results:

| Candidates left once the place is known | Result                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| none, value absent from the vocabulary  | `unknown_value`                                                                                |
| none, value listed                      | `unmapped`, with the reason given by the vocabulary                                            |
| one family, `identity` or `default`     | `identified`: the family; see below for its variants                                           |
| one family, `candidate`                 | `candidates`: not an identification                                                            |
| several families                        | `candidates`, or `composite` when all of them apply together. No family is chosen or preferred |

An `identified` result has two lists of variants, each absent when it covers the whole family. `variants` are all the
parts that the value can mean, approximate matches included: use it to know what remains possible. `exactVariants`
are those the value is defined as, and is not exhaustive. OCPI `DOMESTIC_J` is defined as T12 and T13 (10 A), but a
T23 socket (16 A) is possible too, so the value does not give the rating.

| Example                          | Result                                        |
| -------------------------------- | --------------------------------------------- |
| OCPI `DOMESTIC_A`, no country    | candidates: NEMA 1-15 (`default`), JIS C 8303 |
| OCPI `DOMESTIC_A`, country `JP`  | the same two candidates                       |
| OCPI `DOMESTIC_A`, country `US`  | identified: NEMA 1-15                         |
| TomTom `Tesla`, region `europe`  | one candidate, Type 2, not identified         |
| IRVE `prise_type_combo_ccs`      | one candidate, CCS Combo 2, not identified    |
| IRVE `prise_type_ef`             | candidates: types E and F                     |
| NOBIL `50`                       | composite: Type 2 and Schuko                  |
| Google `EV_CONNECTOR_TYPE_TESLA` | unmapped, `ambiguous`                         |

`bun run validate` checks that a value identifies at most one family, and that any other family listing it is
approximate and has a `context`.

**Compatibility.** `match` keeps its meaning and the new fields are additions. Two things change for a reader of
the JSON: type A, B and I values are again listed by the Japanese, Chinese and Argentine families, so a value
can lead to more families than before; and combined or deprecated values must not be written as plain `broader` or
`exact` ones. A reader that keeps only `exact` and `narrower` gets the same families as before.

### Values without a family

In `mappings/<system>.json`, a listed value that no family lists has `unmapped`, with a `note` and a `reason`:

| `reason`        | Meaning                                                           |
| --------------- | ----------------------------------------------------------------- |
| `sentinel`      | unknown, other or unspecified                                     |
| `not_connector` | not an electrical connector: battery swapping, wireless, hydrogen |
| `ambiguous`     | does not say which connector it is: OCPP `cTesla`, NOBIL 40       |
| `no_family`     | a connector that OpenPlugDB does not describe                     |

Do not force a match to remove one of these. `deprecated` and `composite` mark the other special values.
Catch-all values (`Other1PhMax16A`, wall outlet, household socket) are mapped as `broader`.

eMIP has two numberings that must not be mixed. `ConnectorTypeValue` (static data) often adds a phase
count or a voltage to the connector, hence its `narrower` matches. `ConnectorTypeFootprint` (charge
detail records) names the physical interface only, which is what a family and its variants describe;
phases and voltages are in `electricalProfiles`.

OpenConditions has no list of its own here: it reuses the OCPI connector types, so use `ocpi-2.3.0`.

`sources[]` hold the title, publisher, type (`standard`, `standard_abstract`, `manufacturer`,
`encyclopedia`…), URL and access date. `verification` holds the status (`verified`, `partial`,
`incomplete`), the last verification date and the known gaps.
