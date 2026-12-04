## Context

The downloader was written against one release shape and one release tag. The
repository now publishes two components from the same GitHub releases page:
`teratts-models-v1` (the TeraTTSv2 bundle) and `ruaccent-nn-v1` (the optional
neural accentuation models), and `releases/latest` points at whichever was
published last. The engine resolves the accent component by position, not by
configuration: it looks at `<dirname(bundle)>/ruaccent-nn`, reads
`installed.json` for the variant, and probes `<variant>/nn_omograph/tokenizer.json`
before loading it. The pinned RuVox revision predates that code entirely, so
the engine cannot use the component even when the files are present.

## Goals / Non-Goals

**Goals:**

- Keep the downloader working against the live releases without a local mirror.
- Install the accent component exactly where and how the engine looks for it,
  with the same integrity, resume and atomicity rules as the bundle.
- Report both components in one status snapshot and let the card install
  either one, one task at a time.
- Ship an engine revision that actually uses the installed component.

**Non-Goals:**

- Changing the accent manifest format or the engine's detection rules.
- Managing more than one installed accent variant at a time.
- Moving model weights into the Nix store or the repository.

## Decisions

### The default source is a release tag, not `latest`

`DEFAULT_BUNDLE_URL` becomes
`https://github.com/xilec/RuVox/releases/download/teratts-models-v1`. A tag is
the only stable identifier here: `latest` is shared by unrelated components and
will change again. The accent component gets its own constant,
`DEFAULT_ACCENT_URL`, pointing at `ruaccent-nn-v1`.

Alternative rejected: deriving one component's URL from the other's. The two
releases have different tags and independent publication dates, and a heuristic
would break when either moves.

### `bundle_version` is normalized, not coerced in the UI

The Rust `teratts` manifest declares `bundle_version: u32` and the release
records it as a number; older manifests used a string. `parseManifest` accepts
a positive integer or a non-empty string and stores the string form, so
`InstalledBundle.bundleVersion` and the card keep one type. The raw manifest
bytes are still installed verbatim, because the engine parses them with its own
serde type.

Alternative rejected: rewriting the manifest before promotion. That would make
the downloader responsible for the engine's schema and would hide a future
format change instead of failing on it.

### A foreign manifest is a component mismatch, not invalid JSON

Both manifests carry `format_version: 1`, so the format gate passes for the
wrong component and the generic `bundle-manifest-invalid` message sends the
operator looking for a corrupted download. `parseManifest` checks for
`component` or `variants` first and throws `bundle-component-mismatch` naming
the component and the tag to use; `parseAccentManifest` does the mirror check.
The code maps to `400` like the other request-shape failures.

### The accent component is a sibling directory with its own parser and plan

`src/accent.ts` owns the accent manifest (component + variants), variant
selection, placement (`accentRoot`, `accentPaths`), the installed probe and
promotion. It reuses the transfer, planning and verification helpers from
`src/download.ts` instead of duplicating them.

The destination is `<dirname(resolveBundlePath())>/ruaccent-nn/<variant>` and
the staging directory is `<variant>.partial` next to it, so a rename is a
same-filesystem move. Promotion renames the variant directory into place, writes
`installed.json` through a `.new` sibling, and only then deletes the retired
copy and the other variant. A failure before the record write restores the
previous directory.

Alternative rejected: running the accent download through the bundle's
`BundleManifest` shape. Its `files` list and one flat destination cannot express
variants or the `installed.json` record, and faking them would put accent logic
into the bundle parser.

### One status snapshot, one task, component in the start body

`GET /api/ru-tts/bundle` keeps its route and adds `accent` next to `installed`;
a running task also reports `component` and, for accent, `variant`. `POST`
accepts an optional `{ "component": "teratts" | "accent", "variant"? }` body,
defaulting to the bundle, and refuses a second start with `bundle-busy`
regardless of component. `DELETE` cancels whatever runs.

Alternative rejected: a separate `/bundle/accent` route. Two routes would need
two cancel paths and two busy checks, and the one-task rule would be enforced
twice.

### The card renders both components in separate sections

The existing bundle section keeps its behavior; a second section shows the
accent state (absent/installed with variant) and its download action. The
variant and source are edited as form fields (`accentVariant`, `accentUrl`),
and the download honors the unsaved variant like the audition honors the
unsaved voice. Progress and cancel appear in whichever section owns the running
task; failures follow the component that produced them.

Alternative rejected: a single combined "download everything" button. The
accent component is optional and four times smaller; tying it to the bundle
would make every install slower and hide which component failed.

### The RuVox pin moves to `50aed8a`, with the Nix hash

The service currently pins `e2c6b07`, which has no `teratts/src/accent`. The
bump to `50aed8a` keeps the public API used by `service/src/engine.rs`
(`Engine`, `Language`, `Segment`, `StreamSummary`, `Synthesis`, `SAMPLE_RATE`,
`Error`) intact — verified by `cargo check` and `cargo test` — and only the
`cargoLock.outputHashes` value changes. No service code changes.

Alternative rejected: implementing the accentizer in this repository. That
would copy engine code, which the architecture boundary forbids.

## Risks / Trade-offs

- [The engine's serde type still requires a numeric `bundle_version`] →
  Normalization is only for the Host's view; the release manifest is installed
  byte-for-byte, and a future string-typed engine manifest would be an engine
  incompatibility, not a silent downloader bug.
- [An interrupted fp32 install could leave the engine without accentuation] →
  The int8 directory and `installed.json` are untouched until the new variant is
  complete; the promotion retires the old directory and restores it on a rename
  failure. A test pins this behavior.
- [Two variants on disk would double the footprint] → Promotion deletes the
  other variant and its leftovers only after the new record is written.
- [The pin bump could change engine behavior] → The bump is limited to the
  accentizer; the existing service tests and bundle-gated engine test run
  unchanged. Synthesis quality changes only in stress selection.
- [The accent release may add variants] → Unknown ids are refused with
  `bundle-variant-invalid`; the card offers int8/fp32 through the field hint.

## Migration Plan

No data migration: an installed bundle keeps working, and an existing
string-version manifest still parses. A profile that wants the neural
accentizer downloads it from the card (or via `POST` with
`{"component":"accent"}`) after updating the plugin; the engine picks it up on
the next sidecar start. Rolling back the plugin leaves the component on disk,
which the previous engine revision simply ignores.

## Open Questions

None.
