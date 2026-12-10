## Why

RuVox landed the shared streaming contract and its second conformant engine
(`tts-engine` in xilec/RuVox#416, GigaEdge streaming in #418, TeraTTSv2
streaming in #419, profiles moved next to their engines in #417). The plugin
followed in #8: the sidecar now synthesizes through
`Box<dyn tts_engine::StreamingEngine>` and hands the engine's own
`text_profile()` to the pipeline, so no engine planning lives in this
repository.

What #8 deliberately left out is the second engine. `SynthEngine::load` still
constructs `teratts::Engine` only, the not-ready `describe` still publishes
`terattsv2-distilled`, the WAV route still refuses anything but 44.1 kHz, and
the settings, bundle, voice, cache and card layers still assume TeraTTSv2. A
GigaEdge bundle (24 kHz, `voice_1`/`voice_2`, ~220 MiB) has no way into the
plugin, although the contract already supports it.

This change follows the scope of xilec/dsh-ru-tts#9: add engine selection, plus
the per-engine plumbing above it, with GigaEdge as the new default engine (a
review decision on top of the issue, which proposed keeping TeraTTSv2) while an
existing profile keeps its stored settings and resolves them under the new rules.

## What Changes

- A new `engine` setting (`teratts` or `gigaedge`, default `gigaedge`) that
  reaches the sidecar as `--engine` (falling back to `DSH_RU_TTS_ENGINE`) and is
  part of the shared-client key, so a switch starts a fresh process.
- The sidecar loads the selected engine through the contract
  (`teratts::Engine` or `gigaedge::Engine`) into one `Box<dyn StreamingEngine>`
  and publishes `engine_id`, `sample_rate` and `voices` from the contract
  accessors; a cold `describe` reports the selection's identity and declared
  rate without loading.
- A rate-aware WAV route: the sidecar writes the RIFF/PCM16 frame at
  `Summary::sample_rate`, so GigaEdge answers 24 kHz audio instead of the
  current 44.1 kHz-only refusal. The Opus route already follows the described
  rate and stays unchanged.
- Per-engine bundle defaults: `$XDG_DATA_HOME/ruvox/gigaedge` from
  `gigaedge-models-v1` for GigaEdge, while TeraTTSv2 keeps `ruvox/teratts` and
  `teratts-models-v1`; the downloader gains the `gigaedge` component and its
  destination follows the selection.
- Engine-aware voice resolution: `voice_2` is the GigaEdge default (and the
  fresh-install default) and `ru_m5` the TeraTTSv2 default; a saved voice the
  selected bundle does not offer falls back (engine default, then the first
  bundle voice), while an explicit request voice is never substituted and still
  answers `voice-unknown`.
- The audio-cache fingerprint gains the engine identity with a version bump, so
  a take is never replayed across engines.
- The configuration card gains an engine selector and becomes engine-aware:
  bundle section, download source and component, voice labels and the
  accentuation block (TeraTTSv2 only; GigaEdge has no RUAccent component).
- Documentation, notices and the changelog cover both engines; TeraTTSv2 keeps
  its attribution.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `local-engine-synthesis`: settings resolution gains the engine selection and
  per-engine bundle defaults; the sidecar client key includes the engine; voice
  selection gains per-engine defaults and the not-offered fallback.
- `service-protocol`: a startup argument selects the engine; `describe`/`warmup`
  publish that engine's identity, rate and voices cold and warm; the WAV frame
  is written at the described rate.
- `bundle-download`: the default source, destination, component and status view
  are per engine; the accent component stays TeraTTSv2-only and is refused for
  GigaEdge.
- `audio-cache`: the fingerprint includes the engine identity.
- `speech-ui`: the card gains an engine selector; the model voice map, the
  bundle section and the voice picker become engine-aware.

## Impact

- `service/`: an engine-selection module, selection-aware `load`, cold
  `describe`, and a local RIFF/PCM16 writer replacing the 44.1 kHz-specific
  `teratts` encoder; the RuVox pin is unchanged (already
  `92d436de627891e1af95a1a75566b78e8ec89894`).
- `src/`: the `engine` setting, spawn argument and client key, per-engine
  `resolveBundlePath`, engine-aware voice resolution, the cache fingerprint, the
  bundle component/source and the status view.
- Upgrade path: a profile with no `engine` value and no explicit `bundlePath`
  starts on GigaEdge with the bundle missing until it is downloaded; the status
  and card name the selected engine and the download target.
- `src/client/`: the selector, engine-aware bundle and voice sections, voice
  labels, locale strings.
- Docs: `README.md`, `AGENTS.md`, `CONTEXT.md`, `service/README.md`,
  `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md`, `package.json`,
  `cordis.patch.yml`.
- No protocol revision bump, no change to the dictionary, code-block or
  English-reading semantics, and no engine code in this repository.

## Non-goals

- **Downloading the bundle on upgrade.** Nothing downloads the GigaEdge
  bundle automatically: the card offers it and the first status names the
  bundle path, while `engine: teratts` keeps the old bundle and voice.
- Running both engines in one process or switching without a restart.
- RUAccent for GigaEdge: the accent component belongs to the TeraTTSv2 engine.
- Migrating stored settings: an existing profile keeps its values and resolves
  them under the new rules.
