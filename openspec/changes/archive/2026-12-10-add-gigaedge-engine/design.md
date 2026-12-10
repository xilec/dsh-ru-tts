## Context

The plugin's sidecar already speaks the shared contract: since #8 it holds
`Box<dyn tts_engine::StreamingEngine>`, passes the engine's own
`text_profile()` to the pipeline, and forwards the engine's samples. RuVox
main (`92d436de627891e1af95a1a75566b78e8ec89894`, the revision this repository
pins) ships `tts-engine`, both contract implementations and GigaEdge streaming.

What remains TeraTTSv2-specific in this repository:

- `service/src/engine.rs` constructs `teratts::Engine` unconditionally and
  encodes the WAV frame with `teratts::synth::encode_wav`, refusing any rate
  other than 44.1 kHz.
- `service/src/main.rs` publishes `terattsv2-distilled` and `teratts::SAMPLE_RATE`
  while the engine is cold, and `--bundle` is the only startup argument.
- `src/service.ts` resolves `$XDG_DATA_HOME/ruvox/teratts` and keys the shared
  client on the binary, bundle and runtime only.
- `src/download.ts` knows two components (`teratts`, `accent`) and one default
  source (`teratts-models-v1`).
- `src/model-voice-map.ts` defaults to `ru_m5`; the status view and the card
  assume one bundle and one accent block.
- `src/audio-cache.ts` fingerprints the bundle identity but not the engine.

GigaEdge brings 24 kHz output, two voices (`voice_1` female, `voice_2` male), a
37-file bundle of 219,647,174 bytes under `gigaedge-models-v1`, `model_id
tts.oss.1.0.0`, engine id `gigaedge-tts`, and a Russian-only profile that
narrates Latin text. TeraTTSv2 keeps 44.1 kHz, ten voices, `ru_m5`,
`terattsv2-distilled` and native English reading.

## Goals / Non-Goals

**Goals:**

- One engine selection in settings, reaching the sidecar explicitly, with one
  process per selection.
- Both engines synthesized through the same `StreamingEngine` path; the sidecar
  only chooses the constructor and reports contract accessors.
- A WAV route that works at the described rate for both engines.
- Per-engine bundle defaults (path, source, component) and voice defaults, so
  the card, the downloader and the cache never mix two engines.
- Backward compatibility: TeraTTSv2 remains available and existing profiles
  keep speaking after an explicit switch back from the new GigaEdge default.

**Non-Goals:**

- Loading both engines in one process or switching without a restart.
- Engine code or planning in this repository; the engines own text processing.
- RUAccent for GigaEdge, word timings, protocol revision changes, or new Web
  route shapes.

## Decisions

1. **Engine selection is a setting with two values, defaulting to GigaEdge.**
   `engine` is `teratts` or `gigaedge`; the id the sidecar publishes is the
   contract's (`terattsv2-distilled`, `gigaedge-tts`), not the setting value.
   The default is `gigaedge`: the engine switch is small, and any friction is
   cheaper to find before release than after the deferred flip. Rejected:
   keeping `teratts` as the default (defers the upgrade risk and leaves the new
   engine undiscovered); inspecting the bundle to infer the engine (fragile, and
   the engine is a product choice the operator makes before a bundle exists).

2. **One process per selection; the selection is an explicit startup argument.**
   The Host passes `--engine <teratts|gigaedge>` (falling back to
   `DSH_RU_TTS_ENGINE`, then `gigaedge`) and includes the selection in the
   shared-client key, so changing it retires the warm process and starts a
   fresh one. Rejected: hot switching inside one process (two ONNX session
   sets, ~630 MB of weights resident, and two engines' state to keep coherent);
   two binaries (two packages, two wrappers, doubled profile wiring).

3. **The sidecar owns a small selection enum, not a trait object factory.**
   `EngineChoice { TeraTts, GigaEdge }` parses the argument, names the identity
   and declared rate for a cold `describe`, and loads
   `Box<dyn StreamingEngine>` from the selected crate. Errors stay
   `tts_engine::Error`, mapped to the existing protocol codes. Rejected: a
   registry keyed by strings (the two engines are compiled in; a table adds a
   failure mode without a use), and putting the selection into the protocol
   (the wire shape stays v1; the engine is fixed for the process lifetime).

4. **A cold `describe` reports the selection's identity and declared rate.**
   Before the model loads the sidecar cannot read the bundle without verifying
   it, and the rate is part of the engine contract, not of the manifest read:
   `teratts` → `terattsv2-distilled`/44100, `gigaedge` → `gigaedge-tts`/24000;
   `voices` stays empty and `detail` names the selected engine and bundle.
   After `warmup`, identity, rate and voices come from `engine_id()`,
   `sample_rate()` and `voices()`. Rejected: parsing `manifest.json` in the
   Host for the cold rate (duplicates verification and can disagree with the
   engine), a new protocol field for the selected engine (the `engine` string
   already carries it).

5. **The WAV frame is written at `Summary::sample_rate` by a local writer.**
   A `service/src/wav.rs` module writes a mono 16-bit RIFF/PCM file for any
   positive rate (24 kHz and 44.1 kHz today); `duration_sec` keeps coming from
   `Summary`. The `teratts::synth::encode_wav` call and its 44.1 kHz guard are
   deleted. Rejected: keeping the TeraTTSv2 encoder and answering a typed
   error for GigaEdge (the issue's acceptance requires the WAV route to work
   for both), pulling in an audio crate (the header is forty lines and the
   protocol already fixes the sample format).

6. **Bundle defaults are per engine and the downloader gains a component.**
   `teratts` keeps `$XDG_DATA_HOME/ruvox/teratts` and `teratts-models-v1`;
   `gigaedge` gets `$XDG_DATA_HOME/ruvox/gigaedge` and `gigaedge-models-v1`.
   `BundleComponent` becomes `teratts | gigaedge | accent`, the start route
   accepts `gigaedge`, and the snapshot's `component` follows the task. The
   accent component stays `ruaccent-nn-v1` under `<bundle dir>/ruaccent-nn` and
   is TeraTTSv2-only: an accent start while GigaEdge is selected answers
   `bundle-component-mismatch` with the TeraTTSv2 tag, and the card hides the
   switch. Rejected: one directory for both bundles (a foreign manifest, a
   mixed accent directory, and a downgrade that cannot tell them apart);
   separate downloader instances (the single-task rule and one status route).

7. **A wrong bundle is a typed engine error, not a host-side probe.** When the
   selected engine opens a directory that holds the other engine's bundle, the
   contract returns `BundleNotInstalled` or `BundleCorrupt` naming the path;
   the Host surfaces it through `detail` and the card copy says which engine is
   selected. Rejected: marker-file probing in the Host (duplicates the
   verification the engine already does and would drift when a bundle layout
   changes).

8. **Voice resolution owns one fallback chain.** An explicit request voice wins
   verbatim. Otherwise the saved voice is used when the described bundle offers
   it; when it does not, the engine default (`ru_m5` for TeraTTSv2, `voice_2`
   for GigaEdge) applies if offered, then the first bundle voice. When the
   bundle offers no voices and no voice is configured the request fails with
   `not-configured`. The Host warms the engine whenever it needs the voice list
   (the existing rule, now also when a saved voice must be validated).
   Rejected: falling back inside the sidecar (it cannot see the settings and
   the model voice map), rewriting the stored voice on a switch (operator-owned
   data; the fallback is enough and the card shows the effective voice).

9. **The cache fingerprint carries the engine identity.** `engine` (the
   selection id) joins the canonical fingerprint and
   `CACHE_FINGERPRINT_VERSION` bumps, so a TeraTTSv2 take cannot answer a
   GigaEdge request even if two manifests ever shared a `model_id`. Rejected:
   trusting the manifest identity alone (true today, but the engine is the
   actual discriminator and the key change is cheaper now than after release).

10. **The card leads with the engine selector.** The selector sits before the
    engine settings expander, saves `engine` through the settings namespace,
    re-reads the status and bundle views, retargets the bundle section to the
    selected destination and source, relabels the voice picker with the
    selected bundle's voices and default, and hides the accentuation block for
    GigaEdge. GigaEdge voice labels (`voice_1` Female, `voice_2` Male) live in
    the client; the stored value stays the id. The card states that GigaEdge
    narrates Latin text. Rejected: localized labels from the Host (UI strings
    in the wrong half), renaming the ids (breaks RuVox bundle compatibility).

11. **Licensing keeps both credits.** The repository stays GPL-3.0-only; the
    notices add the `gigaedge` crate (GPL-3.0-only), the GigaEdge weights (MIT,
    Giga), ruBert (Apache-2.0), RUAccent (MIT) and the dictionaries
    (CC-BY-SA). The TeraTTSv2 attribution stays while that engine ships, and
    the product description names both engines.

## Risks / Trade-offs

- **The default flip hits existing profiles** → a profile with no `engine`
  value starts on GigaEdge, so the first status reports the GigaEdge bundle
  missing until it is downloaded; a stored `ru_m5` falls back to `voice_2`, and
  an explicit `bundlePath` pointing at `ruvox/teratts` answers a typed bundle
  error naming the path. The card shows the GigaEdge download, the status
  `detail` names the selected engine, and `engine: teratts` restores the old
  behaviour.
- **GigaEdge narrates Latin text** → English prose loses native reading on the
  new engine; the card states it and TeraTTSv2 stays one click away.
- **Two bundles on disk** → ~220 MiB for GigaEdge on top of ~391 MiB for
  TeraTTSv2; the downloader installs one at a time and the card reports the
  selected engine's destination.
- **A stored `bundlePath` pointing at the other engine's bundle** → the engine
  answers a typed bundle error and `detail` names the path; the card explains
  which engine is selected and offers the correct download.
- **A stored `ru_m5` voice with GigaEdge selected** → the synthesis falls back
  to `voice_2`; the picker keeps `ru_m5` selectable but marks it unavailable,
  so the operator can see and change it.
- **Cache invalidation** → the fingerprint version bump drops old takes; they
  are regenerated on demand, and the Opus cache is not authoritative.
- **No bundle in CI** → the contract's synthetic tests and manifest fixtures
  cover selection, cold describe, 24 kHz WAV framing and error mapping; the
  environment-gated e2e suite covers a real GigaEdge bundle when
  `DSH_RU_TTS_ENGINE=gigaedge` and `GIGAEDGE_BUNDLE` point at it.

## Migration Plan

1. No stored value is rewritten: a profile without `engine` starts on
   `gigaedge`, keeps its paths and voices, and resolves them under the new rules.
2. An upgraded profile finds the GigaEdge bundle missing until it downloads it
   (~220 MB); a stored `ru_m5` falls back to `voice_2`, and an explicit
   `bundlePath` pointing at the TeraTTSv2 directory is reported as a bundle
   error naming the path. Setting `engine` to `teratts` keeps the previously
   installed bundle and voice.
3. Rollback is setting `engine` back to `teratts`; the TeraTTSv2 bundle, voice
   and cache entries stay, and the cache key keeps the engines apart.

## Open Questions

- **Default engine.** Resolved: GigaEdge is the default from this change, so a
  fresh install and an untouched profile start on the new engine. The first
  field report after the flip decides whether the TeraTTSv2 path needs extra
  polish (a size warning before the download, a voice migration hint).
- **Accent switch on a GigaEdge profile.** The accent component stays installed
  and visible only for TeraTTSv2; whether the card should explain the hidden
  switch in a tooltip is cosmetic and can follow the first screenshots.
