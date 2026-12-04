## Why

The fork still speaks the original cloud endpoint: the Host holds an API key, posts
to `chat/completions` and wraps the response in a WAV container it does not
understand. The engine it is supposed to use — TeraTTSv2 from RuVox — already
ships in the sidecar, so the plugin's whole Host surface (settings vocabulary,
synthesis path, speech history metadata, error codes) is built around a cloud
provider that no longer exists in the product. Wiring the browser half to the
local engine is what turns this repository from an adapted cloud client into the
local TTS plugin it advertises.

## What Changes

- **Host synthesis path.** The Host spawns `dsh-ru-tts-service` once, keeps it
  warm between syntheses, matches requests by id, restarts it after a crash and
  maps its error codes onto the Web routes. No HTTP client, no API key, no
  credential reference anywhere.
- **Settings vocabulary.** `apiKeyEnv`, `baseUrl`, `model`, `style` and
  `voiceSamplePath` are removed; `servicePath`, `bundlePath`,
  `onnxRuntimePath`, `voice`, `maxChars` and `timeoutMs` replace them. The
  status view reports engine identity, readiness, the resolved bundle path and
  the bundle's voices instead of credential presence.
- **BREAKING** for existing profiles: values under the old field names are
  ignored, and a profile without a model bundle now reports "not ready" instead
  of silently synthesizing against the cloud.
- **Browser half.** The configuration card, speak entry, player and speech
  history page keep their behavior but render English copy and the new fields;
  the readiness banner replaces the "key configured" check.
- **Removals.** The Raw-PCM-to-WAV helper (`src/wav.ts`), the original cloud HTTP stub
  script and the original cloud request-shape tests are deleted; the sidecar answers with
  a complete WAV.
- **Verification.** A protocol test spawns a stub speaking the real wire
  format (audio frames, error frames, crash, shutdown), and `just live-e2e`
  runs the built sidecar against an installed bundle for a real end-to-end
  check.

## Capabilities

### New Capabilities

- `service-protocol`: the newline-delimited JSON contract between the Host and
  the sidecar — request methods, response frames, request ids, cancellation,
  protocol revision and the stable error codes.
- `local-engine-synthesis`: how the Host turns a settings section and a text
  into WAV — the settings resolution rules, sidecar lifecycle and supervision,
  text normalization and clamping, voice selection, and the HTTP semantics of
  the status/synthesize/history routes.
- `speech-ui`: the browser-side behavior — the speak entry under a finalized
  assistant message, the inline player, the configuration card (fields,
  readiness, audition) and the speech-history page.

### Modified Capabilities

<!-- None: openspec/specs/ is still empty, so every capability here is new. -->

## Non-goals

- Downloading or installing the model bundle; the operator points the plugin at
  an existing RuVox bundle for now.
- Streaming playback in the browser (the sidecar streams PCM, the plugin
  requests one complete WAV per message).
- `durationScale` / per-call engine tuning: TeraTTSv2 options are fixed when
  the engine loads, so the field stays rejected until RuVox exposes a per-call
  API.
- Nix packaging of the service and the plugin bundle (separate change).
- Platform support beyond Linux.

## Impact

- `src/settings.ts`, `src/tts.ts`, `src/index.ts`, new `src/service.ts`,
  `src/tool.ts`; `src/wav.ts` and the original cloud client disappear.
- `src/client/*`: settings controller, configuration card, status store,
  locales, speak action; `src/client/api.ts` request shape loses `style`.
- `tests/`: new `service.test.mjs` plus `tests/fixtures/stub-service.mjs`;
  rewritten `tts.test.mjs` and `say-tool.test.mjs`; `wav.test.mjs` removed.
- `scripts/live-e2e.mjs` rewritten for the sidecar, `scripts/stub-e2e.mjs`
  removed, `justfile` gains `service-build` and `live-e2e`.
- RuVox git dependencies stay pinned at the merged revision; no engine code
  lands here.
