## MODIFIED Requirements

### Requirement: Bundle source resolution

The Host MUST resolve a bundle source as a base URL plus the fixed manifest name
`manifest.json`, where the configured `bundleUrl` overrides a built-in default
that points at the selected engine's release: `teratts-models-v1` for TeraTTSv2
and `gigaedge-models-v1` for GigaEdge. The accent component MUST be resolved the
same way from `accentUrl`, whose built-in default points at the
`ruaccent-nn-v1` release, and MUST be installed under
`<dirname(bundlePath)>/ruaccent-nn`; it belongs to TeraTTSv2 only. A source MUST
use `https:`; `http:` MUST be accepted only when the host is a loopback address.
A blank URL MUST fall back to its default. The bundle destination MUST be the
resolved `bundlePath` of the selected engine (blank resolves
`$XDG_DATA_HOME/ruvox/teratts` or `$XDG_DATA_HOME/ruvox/gigaedge`), and the
downloader MUST NOT read the destination until the source has been validated.

#### Scenario: Default source

- **WHEN** the operator starts a download with a blank `bundleUrl` and the
  selected engine is TeraTTSv2
- **THEN** the Host fetches `manifest.json` from the built-in
  `teratts-models-v1` release base

#### Scenario: Default source on GigaEdge

- **WHEN** the operator starts a download with a blank `bundleUrl` and the
  selected engine is GigaEdge
- **THEN** the Host fetches `manifest.json` from the built-in
  `gigaedge-models-v1` release base into the GigaEdge destination

#### Scenario: Plain HTTP is refused

- **WHEN** `bundleUrl` names an `http:` host that is not loopback
- **THEN** the start route answers `400` with code `bundle-source-invalid` and no
  request leaves the Host

#### Scenario: Default accent source

- **WHEN** the operator starts an accent download with a blank `accentUrl`
- **THEN** the Host fetches `manifest.json` from the built-in `ruaccent-nn-v1`
  release base and installs the variant under `<dirname(bundlePath)>/ruaccent-nn`

### Requirement: Manifest validation

The downloader MUST parse the fetched manifest, MUST enforce its
`format_version`, and MUST reject the manifest before any file request when an
entry has a missing or empty `path`, a path that is absolute or escapes the
bundle directory, a duplicate `path`, a missing or empty `asset`, an asset name
containing `/`, or a non-hex `sha256`. The manifest's `bundle_version` MUST be
accepted as a positive integer or as a non-empty string and MUST be normalized
to the string form for the installed-bundle view. A manifest that names a
component (`component`) or lists `variants` MUST be refused with
`bundle-component-mismatch` and a message naming the selected engine's release
tag (`teratts-models-v1` or `gigaedge-models-v1`), not with
`bundle-manifest-invalid`. A rejected manifest MUST leave the destination and
the staging directory unchanged.

#### Scenario: Traversal is rejected

- **WHEN** a manifest lists `../../etc/passwd`
- **THEN** the start route reports `bundle-manifest-invalid` and no file is
  requested

#### Scenario: Format version mismatch

- **WHEN** a manifest declares a `format_version` the engine does not accept
- **THEN** the download is refused with code `bundle-manifest-invalid`

#### Scenario: Numeric bundle version

- **WHEN** a manifest records `bundle_version` as the number `1`
- **THEN** the download is accepted and the installed-bundle view reports the
  version as the string `"1"`

#### Scenario: Foreign component release

- **WHEN** the GigaEdge source answers with a manifest that names the
  `ruaccent-nn` component
- **THEN** the start route answers `400` with code `bundle-component-mismatch`
  and a message naming the `gigaedge-models-v1` tag

#### Scenario: Foreign component on TeraTTSv2

- **WHEN** the TeraTTSv2 source answers with a manifest that names the
  `ruaccent-nn` component
- **THEN** the message names the `teratts-models-v1` tag

### Requirement: Progress and status route

`GET /api/ru-tts/bundle` MUST answer `200` with a snapshot that always contains
`state` (`idle`, `running` or `failed`), `installed` (`present`, `valid`,
`path`, and the installed `bundleVersion` and voice ids when the manifest is
readable) and `accent` (`present`, `valid`, `path`, and the installed `variant`
when a complete variant is loadable). `installed` MUST describe the selected
engine's bundle destination. While a task is live the snapshot MUST also carry
`phase` (`manifest`, `download`, `verify` or `install`), the current file index
and name, bytes done and total, an estimated rate, the component the task
installs (`teratts`, `gigaedge` or `accent`), and the accent `variant` for
accent tasks. The route MUST NOT start, resume or cancel work.

#### Scenario: Idle profile without a bundle

- **WHEN** no download has run and no bundle exists
- **THEN** the snapshot reports `state: idle`, `installed.present: false` and
  `accent.present: false`

#### Scenario: Progress while downloading

- **WHEN** a download is in its transfer phase
- **THEN** the snapshot reports the phase, the current file, the component, and
  increasing byte counts between two calls

#### Scenario: GigaEdge bundle status

- **WHEN** the selected engine is GigaEdge and its bundle is installed
- **THEN** the snapshot's `installed` describes the GigaEdge destination and its
  voice ids

#### Scenario: Accent status after install

- **WHEN** the int8 accent variant is installed
- **THEN** the snapshot reports `accent.present: true`, `accent.valid: true` and
  `accent.variant: "int8"`

### Requirement: Start and cancel routes

`POST /api/ru-tts/bundle` MUST start a download and answer `202` with the
started snapshot. The request body MAY name the component (`teratts`,
`gigaedge` or `accent`) and, for an accent task, the variant id; a missing
component MUST default to the selected engine's bundle component. An accent
start while the selected engine is not TeraTTSv2 MUST answer `400` with
`bundle-component-mismatch` naming the TeraTTSv2 release tag, and an unknown
component or variant field MUST answer `400`. A second start while a task is
live MUST answer `409` with code `bundle-busy` regardless of component.
`DELETE /api/ru-tts/bundle` MUST abort a live task and answer `204`, and MUST
answer `409` with `bundle-busy` when no task is running. Both routes MUST require
the WebServer's authentication admission, and neither MUST block the response
until the download finishes.

#### Scenario: Second start is refused

- **WHEN** a download is running and the client starts another one
- **THEN** the answer is `409` with code `bundle-busy` and the running task keeps
  its progress

#### Scenario: Cancel stops the transfer

- **WHEN** the client cancels a running download
- **THEN** the answer is `204`, the snapshot returns to `idle` and no further
  file requests are made

#### Scenario: Accent start

- **WHEN** the client posts `{"component":"accent","variant":"int8"}`
- **THEN** the started snapshot reports `component: accent` and
  `variant: int8`, and the accent variant is installed next to the bundle

#### Scenario: GigaEdge start

- **WHEN** the client posts `{"component":"gigaedge"}` with GigaEdge selected
- **THEN** the started snapshot reports `component: gigaedge` and the GigaEdge
  destination

#### Scenario: Accent start on GigaEdge is refused

- **WHEN** the client posts `{"component":"accent"}` while the selected engine is
  GigaEdge
- **THEN** the answer is `400` with code `bundle-component-mismatch` naming
  `teratts-models-v1`

### Requirement: Accent component installation

The downloader MUST install the accent component only for TeraTTSv2: the
RUAccent model belongs to that engine, and GigaEdge carries its own
pronunciation stage. For TeraTTSv2 it MUST parse the accent manifest as a
separate schema (`format_version` 1, `component` equal to `ruaccent-nn`, and a
non-empty `variants` list) and MUST select exactly one variant: `int8` by
default and `fp32` when configured. It MUST plan and verify the selected
variant's files with the same size and sha256 rules, resume behavior and
progress reporting as the bundle, MUST stage them under `<root>/<variant>.partial`,
MUST promote by renaming the variant directory into `<root>/<variant>`, MUST
write `<root>/installed.json` as `{"variant":"<id>"}` atomically, and MUST
remove the other variant and leftover staging copies only after that record is
written. A failure before the record write MUST leave the previously installed
variant loadable. A variant MUST count as installed only when
`<root>/<variant>/nn_omograph/tokenizer.json` exists.

#### Scenario: Install the default variant

- **WHEN** an accent download finishes with the default settings
- **THEN** `ruaccent-nn/int8/nn_omograph/tokenizer.json` exists,
  `installed.json` records `{"variant":"int8"}`, and no staging directory
  remains

#### Scenario: Failed replacement keeps the old variant

- **WHEN** an fp32 install fails verification while int8 is installed
- **THEN** the status reports `bundle-integrity-failed`, the int8 directory and
  its record are unchanged, and no fp32 directory is installed

#### Scenario: Variant switch removes the other one

- **WHEN** fp32 is installed over int8
- **THEN** the int8 directory is removed and `installed.json` records `fp32`
