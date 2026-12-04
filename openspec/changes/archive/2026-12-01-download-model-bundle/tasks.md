## 1. Host downloader

- [x] 1.1 Add `bundleUrl` to the settings schema and constants (default: RuVox
      release base; blank keeps the default) and thread it through
      `resolveEngineConfig`.
- [x] 1.2 Write `src/download.ts`: manifest fetch and validation (format
      version, relative paths, flat assets, hex sha256, unique entries).
- [x] 1.3 Write the planner (skip/reuse/fetch against the destination and the
      staging directory) with unit tests for each decision.
- [x] 1.4 Implement the transfer: streaming hash, size check, `.part` files,
      range resume with the `206` guard, abort support, and the staging
      directory layout.
- [x] 1.5 Implement promotion: rename into the destination, manifest last, and
      leave the previous bundle intact on any earlier failure.
- [x] 1.6 Implement the downloader service (state machine, single flight,
      snapshot with bytes/rate, failure codes) and the disk-space pre-flight.

## 2. Routes

- [x] 2.1 Register `POST /api/ru-tts/bundle` (202/409) and
      `DELETE /api/ru-tts/bundle` (204/409) with the existing error-body
      helpers.
- [x] 2.2 Register `GET /api/ru-tts/bundle` returning the snapshot, including
      the installed manifest summary.
- [x] 2.3 Cover the routes with unit tests against a local HTTP fixture server
      (happy path, busy, cancel, checksum mismatch, traversal, plain HTTP).

## 3. Browser half

- [x] 3.1 Add the bundle client calls to `src/client/api.ts` and the copy for
      the new states and error codes to `src/client/locales.ts`.
- [x] 3.2 Extend `BundleConfigCard.tsx`: installation states, progress bar,
      download/cancel/retry actions, and polling while a task runs.
- [x] 3.3 Add a `bundleUrl` field to the card with the same staged-form
      semantics as the other fields.

## 4. End-to-end and docs

- [x] 4.1 Add a small fixture bundle (tiny files, valid manifest) and e2e that installs it through the routes, refuses a second start, cancels, and surfaces integrity and manifest failures.
- [x] 4.2 Document the download flow in README, add the CHANGELOG entry, and
      update the settings table.
- [ ] 4.3 Run the validation group: `just lint`, `just test`, `just validate`,
      `just e2e`.
