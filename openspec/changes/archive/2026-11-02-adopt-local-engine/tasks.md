## 1. Service protocol

- [x] 1.1 Confirm the sidecar protocol surface (`describe`, `warmup`,
  `synthesize`, `cancel`, `shutdown`; `audio`/`done` frames; stable error codes)
  matches `service/README.md` and `service/src/protocol.rs`
- [x] 1.2 Implement the Host client: lazy spawn with `--bundle`, request-id
  matching over readline, timeout per request, pending rejection on exit
- [x] 1.3 Check `protocol_version` in `describe` and fail with `unsupported`
- [x] 1.4 Shut the shared client down from the plugin's dispose effect
- [x] 1.5 Cover the client with a stub process: describe, WAV frame decode,
  error frame, crash and respawn, graceful shutdown

## 2. Host synthesis

- [x] 2.1 Replace the settings vocabulary with `servicePath`, `bundlePath`,
  `onnxRuntimePath`, `voice`, `maxChars`, `timeoutMs` and their defaults
- [x] 2.2 Resolve explicit paths verbatim and blanks via env/workspace/XDG
  fallbacks; keep non-positive budgets on the defaults
- [x] 2.3 Implement the engine layer: Markdown normalization, clamp to
  `maxChars`, empty-text rejection, voice precedence, failure mapping
- [x] 2.4 Rewire the status, synthesize and history routes to the engine layer
  and keep the error-status mapping (400/503/504/502)
- [x] 2.5 Delete the original cloud HTTP client, the credential plumbing and the raw-PCM
  WAV helper
- [x] 2.6 Update the say tool for the local engine and record the engine
  identity in the speech history
- [x] 2.7 Rewrite the engine and tool unit tests against an injected fake client

## 3. Browser half

- [x] 3.1 Update the status store and API types to `ready`/`engine`/`voices`
- [x] 3.2 Rework the settings controller and configuration card for the new
  fields, the readiness banner and the audition
- [x] 3.3 Gate the speak action on readiness and map the new failure codes to
  copy
- [x] 3.4 Ship the English locale dictionary and alias the Chinese seat to it

## 4. Verification and docs

- [x] 4.1 Add `just service-build` and `just live-e2e`; verify a real synthesis
  against an installed bundle
- [x] 4.2 Update `README.md` and `CHANGELOG.md` for the local engine
- [x] 4.3 Install the plugin into a disposable DSH profile and verify
  `/api/ru-tts/status` and `/api/ru-tts/synthesize` over HTTP
- [x] 4.4 Run `dsh-ru-tts-reviewer` over the change and address findings
- [x] 4.5 Re-run the reviewer over the fix commit
- [x] 4.6 Validate the change with `openspec validate --strict` and archive it
  into `openspec/specs/`

## 5. Gates after the review fixes

- [x] 5.1 `just lint` clean (tsc, cargo fmt, clippy)
- [x] 5.2 `just test` green, including the cold-sidecar, handshake, timeout
  and unknown-code cases
- [x] 5.3 Live profile re-check with the release service: the status route
  answers in milliseconds, the first synthesis loads the model once, and the
  next status read reports the engine ready
