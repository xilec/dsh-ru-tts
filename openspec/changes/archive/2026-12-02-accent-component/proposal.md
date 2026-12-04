## Why

The model downloader stopped working against the live RuVox releases: the
default source follows the `latest` release, which now publishes the
`ruaccent-nn` component instead of the TeraTTSv2 bundle, and the TeraTTSv2
manifest records `bundle_version` as a number while the downloader only accepts
a string. Even with a corrected source, the engine's optional neural
accentuation component can only be installed by RuVox itself, so a profile
without it falls back to the dictionary and mispronounces homographs.

## What Changes

- The default bundle source becomes the `teratts-models-v1` tag instead of
  `releases/latest`; `bundleUrl` still overrides it.
- The manifest parser accepts `bundle_version` as a number or a string and
  normalizes it to a string for the installed-bundle view.
- A manifest that names another component (`component` or `variants`) is refused
  with a dedicated `bundle-component-mismatch` code and a message naming the
  TeraTTSv2 tag, instead of the generic `bundle-manifest-invalid`.
- The downloader installs the optional `ruaccent-nn` component next to the
  TeraTTSv2 bundle: its own manifest parser (component + variants), `int8`
  (default) or `fp32` variant, atomic promotion with `installed.json`, one
  variant installed at a time, and the same planning, resume, progress, cancel
  and integrity rules as the bundle.
- New settings `accentUrl` and `accentVariant`; the configuration card gains an
  accent section with the installed variant and a download action.
- `GET /api/ru-tts/bundle` reports the accent component's state next to the
  bundle; `POST` accepts `{ "component": "teratts" | "accent", "variant"? }`.
- The RuVox git pin moves to the revision that ships the neural accentizer
  (`50aed8a`), with the Nix source hash updated; the sidecar's public API use is
  unchanged.

## Capabilities

### New Capabilities

None: the accent component is part of the existing download capability.

### Modified Capabilities

- `bundle-download`: default source tag, numeric `bundle_version`, the
  component-mismatch failure, the accent-component download and its status.
- `speech-ui`: the configuration card's accent fields, section and failure copy.

## Impact

- `src/download.ts`, new `src/accent.ts`, `src/bundle-downloader.ts`,
  `src/index.ts`, `src/settings.ts`.
- `src/client/api.ts`, `src/client/BundleConfigCard.tsx`,
  `src/client/settings-controller.ts`, `src/client/locales.ts`.
- `service/Cargo.toml`, `service/Cargo.lock`, `nix/service.nix` (RuVox pin and
  hash).
- Tests: manifest fixtures from both live releases, accent unit tests, bundle
  e2e coverage; `openspec/specs/bundle-download`, `openspec/specs/speech-ui`,
  README and CHANGELOG.

## Non-goals

- No change to the accent manifest or the engine's detection rules; the
  downloader mirrors them.
- No deletion or management UI for the accent component beyond re-downloading a
  variant.
- No engine code copied into this repository: the neural accentizer arrives with
  the bumped RuVox revision.
