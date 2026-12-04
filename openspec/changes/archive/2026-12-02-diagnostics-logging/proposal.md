## Why

The sidecar links `tracing` through the engine crates but installs no
subscriber, so every engine event — bundle load, neural accentuation, synthesis
failures, normalization warnings — is discarded. The Host reads the sidecar's
stderr and throws it away as well, which leaves a broken engine with no
evidence beyond a generic error in the page.

## What Changes

- The sidecar installs a `tracing` subscriber on stderr with an `EnvFilter`
  from `RUST_LOG`, defaulting to `info,ort=warn` so engine events are visible
  without the ONNX Runtime crate's per-session noise. Stdout stays reserved for
  protocol lines.
- The Host forwards the sidecar's stderr and its own download lifecycle to a
  rotating log, `<profile>/ru-tts-logs/service.log`: 2 MiB per file, three
  files, one timestamped line per entry.
- Logging is best-effort: an unwritable log directory never fails a synthesis
  or a download.

## Capabilities

### New Capabilities

- `diagnostics`: where the plugin's diagnostic events go and how the log is
  bounded.

### Modified Capabilities

None.

## Impact

- `service/src/main.rs`, `service/Cargo.toml`, `service/Cargo.lock` (new
  `tracing-subscriber` dependency), `src/log.ts`, `src/service.ts`,
  `src/bundle-downloader.ts`, `src/index.ts`.
- `tests/log.test.mjs`, `tests/e2e/bundle-download.test.mjs`, README,
  `service/README.md`, CHANGELOG.

## Non-goals

- Structured or remote log shipping, per-request tracing spans in the Host, and
  a user-facing log viewer.
- Changing the protocol: diagnostics remain out-of-band on stderr.
