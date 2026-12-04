## Why

The plugin advertises a local engine, but a fresh profile dead-ends on
`bundle-missing`: the 410 MiB model bundle has to be produced by hand with
`teratts/export` against a Hugging Face snapshot, and the only documented way
to get one is to clone RuVox and run `uv`. Every operator who installs the
plugin hits that wall, and the settings card cannot tell an outdated bundle
from a missing one. RuVox already publishes the bundle as flat GitHub release
assets with a `manifest.json` that lists every file's size and sha256, so the
plugin can fetch, verify and install the bundle itself.

## What Changes

- **Bundle downloader in the Host.** A new service reads the release manifest,
  plans the file set, downloads missing or mismatched files to a staging
  directory, verifies size and sha256, then promotes them into the bundle
  directory with the manifest written last. A partially written bundle is never
  visible to the engine.
- **Source configuration.** `bundleUrl` gains a default pointing at the RuVox
  release assets and stays overridable; the existing `bundlePath` becomes the
  destination (blank keeps resolving to the RuVox data directory).
- **HTTP surface.** The new routes start a download, report its progress
  (phase, file index, bytes, speed) and cancel it. Exactly one download runs per
  Host; a second start answers `409`.
- **Browser surface.** The configuration card shows whether the bundle is
  installed, offers a download button with a progress bar and a cancel action,
  and reports failures with actionable copy. The card no longer requires a
  manual bundle path to become ready.
- **Integrity and safety.** HTTPS by default, mandatory sha256 per file, size
  checks, a path-traversal guard on manifest entries, atomic rename of the
  finished tree, resume of an interrupted file with a range request, and a disk
  space pre-flight.
- **Verification.** Unit tests for manifest validation, planning and checksum
  enforcement against a local HTTP server, plus profile-level e2e that installs
  a small fixture bundle through the route and synthesizes from it.

## Capabilities

### New Capabilities

- `bundle-download`: how the Host turns a release manifest into an installed
  bundle — source resolution, planning, transfer, verification, promotion,
  progress reporting, cancellation and the failure codes of the two routes.

### Modified Capabilities

- `speech-ui`: the configuration card gains bundle-installation states (absent,
  downloading, verifying, ready, failed) and their actions.

## Impact

- `src/download.ts` (new), `src/index.ts` (config field, route groups),
  `src/settings.ts` (constants), `src/client/api.ts`,
  `src/client/BundleConfigCard.tsx`, `src/client/locales.ts`.
- New Host routes under `/api/ru-tts/bundle`; the status route keeps its shape
  (readiness already reports the resolved bundle path).
- No change to the sidecar protocol: the engine still reads a verified bundle
  directory and keeps ignoring how it appeared.
- Documentation: README install section, CHANGELOG; the `nix` packaging and the
  e2e harness are unaffected except for a new fixture.
