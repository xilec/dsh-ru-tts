## 1. Prerequisites

- [x] 1.1 RuVox #415 landed: `tts-engine` with `StreamingEngine`, the shared
  types and the conformance suite (xilec/RuVox#416), GigaEdge streaming (#418),
  TeraTTSv2 streaming (#419), profiles moved next to their engines (#417).
- [x] 1.2 This repository followed in #8: the sidecar drives
  `Box<dyn StreamingEngine>`, passes `text_profile()` to the pipeline and maps
  the shared error.
- [x] 1.3 The pinned revision `92d436de627891e1af95a1a75566b78e8ec89894` already
  contains the contract and both implementations; no bump is needed for this
  change.

## 2. Sidecar engine selection

- [x] 2.1 Add `EngineChoice` to `service/src/engine.rs`: parse
  `teratts`/`gigaedge`, expose the contract identity (`terattsv2-distilled` /
  `gigaedge-tts`) and declared rate (44100 / 24000), and load the selected crate
  into `Box<dyn StreamingEngine>`; unit tests cover parse, default and an
  unknown value.
- [x] 2.2 Parse `--engine` in `service/src/main.rs` before the worker starts,
  fall back to `DSH_RU_TTS_ENGINE`, then `gigaedge`; an unknown value exits
  the failure.
- [x] 2.3 Report the selection's identity and declared rate from a cold
  `describe` and the contract accessors after `warmup`; drop the hardcoded
  `ENGINE_ID`/`teratts::SAMPLE_RATE`; tests cover cold and warm for both
  engines.
- [x] 2.4 Make the sidecar's default bundle directory engine-aware (the Host
  still passes `--bundle`); unit tests cover both defaults.

## 3. Rate-aware WAV route

- [x] 3.1 Add `service/src/wav.rs`: a mono 16-bit RIFF/PCM writer for any
  positive rate, with the header sizes and duration derived from the sample
  count; unit tests pin 24 kHz and 44.1 kHz headers and byte counts.
- [x] 3.2 Replace `teratts::synth::encode_wav` and the 44.1 kHz guard with the
  writer at `Summary::sample_rate`; a fake 24 kHz engine answers a WAV frame
  instead of `engine-failed`; `duration_sec` keeps coming from `Summary`.
- [x] 3.3 Extend the service route tests: GigaEdge-sized 24 kHz WAV frame,
  streamed PCM at the described rate, and the unchanged 44.1 kHz TeraTTSv2
  shape.

## 4. Host engine setting and sidecar wiring

- [x] 4.1 Add the `engine` setting (`gigaedge` default, `teratts` alternative)
  to the schema and the settings section, with the client-facing union and the
  status view field.
- [x] 4.2 Pass `--engine` in the spawn arguments and include the selection in
  `ServiceOptions` and the shared-client key; a test proves a changed engine
  retires the process instead of reusing it.
- [x] 4.3 Make `resolveBundlePath(configured, engine)` engine-aware
  (`ruvox/gigaedge` vs `ruvox/teratts`); tests cover both defaults, the explicit
  path and the environment override.
- [x] 4.4 Keep the status view's `engine` the selected contract identity even
  when the sidecar is cold or fails to start, and use the selected engine's
  fallback identity instead of the global `ENGINE_NAME`.
- [x] 4.5 Implement the voice resolution chain: request voice verbatim, saved
  voice when offered, engine default (`voice_2` / `ru_m5`) when offered, first
  bundle voice otherwise; warm the engine when the voice list is needed; tests
  cover each step and the `voice-unknown` path.
- [x] 4.6 Cover the upgrade path: a profile with no `engine` value and no
  explicit `bundlePath` resolves to the GigaEdge destination and reports the
  missing bundle in `detail`; a stored TeraTTSv2 `bundlePath` answers a typed
  bundle error naming the path; tests pin both.

## 5. Bundle download per engine

- [x] 5.1 Extend `BundleComponent` to `teratts | gigaedge | accent`, default the
  start route's missing component to the selected engine, accept `gigaedge`,
  and refuse `accent` while GigaEdge is selected with
  `bundle-component-mismatch`; route tests cover each case.
- [x] 5.2 Resolve the default source per engine (`teratts-models-v1` /
  `gigaedge-models-v1`) and the destination from the selected engine's
  `bundlePath`; tests cover both sources, a GigaEdge manifest fixture with
  object voices (`voice_1`, `voice_2`) and an engine-aware
  `bundle-component-mismatch` message naming the selected tag.
- [x] 5.3 Make the installed-bundle probe and the status snapshot describe the
  selected engine's destination; tests cover an installed GigaEdge bundle and
  its voice ids.
- [x] 5.4 Keep the accent probe TeraTTSv2-only: the switch is hidden for
  GigaEdge and the sidecar does not load an accent component for it.

## 6. Cache

- [x] 6.1 Add the engine identity to the cache fingerprint and bump
  `CACHE_FINGERPRINT_VERSION`; a test proves the same text under two engines
  resolves to different keys.

## 7. Configuration card and locales

- [x] 7.1 Render the engine selector before the "Engine settings" expander,
  save `engine` through the settings namespace, re-read the status and bundle
  views, and retarget the bundle and voice sections; tests cover the fresh
  default and the switch.
- [x] 7.2 Make the bundle section engine-aware: destination hint, default
  source, transfer size, installed version and voice count, and the absent
  accent block for GigaEdge; tests cover both engines.
- [x] 7.3 Label GigaEdge voices (`voice_1` Female, `voice_2` Male) and the
  per-engine default voice, keep an unavailable saved id visible, and state
  that GigaEdge narrates Latin text.
- [x] 7.4 Add the locale strings for the selector, the engine copy and the
  engine-aware bundle/voice labels.

## 8. Documentation and notices

- [x] 8.1 Update `README.md`: both engines, the engine setting, per-engine
  bundle sizes and sources, the GigaEdge Latin note, the upgrade note for
  stored voices and explicit paths, both attribution lines.
- [x] 8.2 Update `AGENTS.md`, `CONTEXT.md`, `service/README.md` (the `--engine`
  argument, both engines, the shared contract), the `cordis.patch.yml` comment
  and the `package.json` description.
- [x] 8.3 Extend `THIRD_PARTY_NOTICES.md` with the `gigaedge` crate and the
  GigaEdge bundle (GigaEdge weights MIT, ruBert Apache-2.0, RUAccent MIT,
  dictionaries CC-BY-SA) without dropping the TeraTTSv2 credit.
- [x] 8.4 Add the `CHANGELOG.md` entry.

## 9. Validation

- [x] 9.1 `nix develop -c just lint` (cargo fmt, clippy, tsc).
- [x] 9.2 `nix develop -c just test` (node tests and cargo tests).
- [x] 9.3 `nix develop -c npm run build` and `git diff --exit-code -- lib`.
- [x] 9.4 `npx --yes @fission-ai/openspec@1.6.0 validate add-gigaedge-engine
  --strict` and `nix develop -c just validate`.
- [ ] 9.5 Manual end-to-end in a scratch profile with both bundles: cold status,
  download, audition at 24 kHz and 44.1 kHz, stream and WAV routes, a voice
  switch, a cancel, and a switch to TeraTTSv2 and back. The environment-gated
  e2e suite covers the GigaEdge bundle path.
- [ ] 9.6 Upgrade check in a scratch profile that already has the TeraTTSv2
  bundle and no `engine` value: the first status is not ready and names the
  GigaEdge bundle path, the card offers the download, and setting
  `engine: teratts` restores the previous engine, bundle and voice.
