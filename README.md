# dsh-ru-tts

Local Russian text-to-speech for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
A speak icon in the turn header and at the end of every finalized assistant message, a persistent full-width
dock with a sequential answer queue, pitch-preserving speed and volume, and a
bounded replay cache — all powered by the
[RuVox](https://github.com/xilec/RuVox). No cloud API, no API key, no GPU.


## How it fits together

```
browser (DSH Web UI)               Host (Node)                      sidecar (Rust)
┌────────────────────┐  WAV   ┌───────────────────────┐  JSON-lines  ┌───────────────────────┐
│ speak button       │ ─────► │ @rutts/dsh-ru-tts        │ ───────────► │ dsh-ru-tts-service    │
│ speech dock/queue  │ ◄───── │ Web routes + settings │ ◄─────────── │ teratts + tts-normalize    │
│ audio cache        │        │ process supervision   │    audio     │ TeraTTSv2 ONNX bundle │
└────────────────────┘        └───────────────────────┘              └───────────────────────┘
```

- **Engine** — `teratts` (TeraTTSv2 flow-matching ONNX model, four sessions,
  44.1 kHz) plus the RuVox normalization pipeline, both consumed as git
  dependencies and developed in the RuVox repository, never copied here.
- **Service** — one long-lived process per DSH profile: one model load, a
  synthesis queue, cancellation, per-sentence streaming.
- **Plugin** — Cordis Host plugin with Web routes (status, synthesize, PCM and
  Opus streams, cache, bundle download) and a browser half rendering the UI
  through DSH client slots.
- **Progressive playback** — ffmpeg encodes the engine's PCM to Opus/WebM while
  it arrives, and the browser appends it to a MediaSource, so audio starts with
  the first sentence and playbackRate time-stretches without changing pitch.
  Seeking stays inside the buffered range; a darker band shows received audio.
  The composer-width dock above the input keeps the queue of answers visible and
  playable while the transcript scrolls, and is the only player surface: there
  is no inline player beside the speak button.
- **Audio cache** — a finished Opus/WebM take is stored under the profile, keyed
  by the raw request text and a fingerprint of the voice, reading modes,
  dictionary and bundle. Replaying an answer serves that file without synthesis;
  the separate Speech cache card section sets a 30-day limit and a 500 MiB budget
  and clears the store. Earlier builds saved WAV history; the plugin no longer
  reads that directory.

## Requirements

- Linux x86_64/aarch64 for the Nix build; release sidecars are provided for
  Linux x86_64 and Windows x86_64 (preview).
- The TeraTTSv2 model bundle (~410 MiB): the settings card downloads it from
  the RuVox release assets, or you can point the plugin at a bundle installed by
  RuVox. The optional RUAccent neural accentuation component (~138 MiB) can be
  downloaded from the same card.
- `ffmpeg` on `PATH` (or `DSH_RU_TTS_FFMPEG` pointing at it) for Opus streaming.
- Nix with flakes for the development environment.
- DeepSeek Harness `>=0.2.3-alpha.3 <0.3.0`.

## Prebuilt packages

A release carries one platform-independent plugin archive and one sidecar per
platform. The sidecars bundle ONNX Runtime 1.27.1 but not `ffmpeg` or the model
bundle; install `ffmpeg` and let the settings card download the bundle.

| Archive | Contents |
|---|---|
| `dsh-ru-tts-0.3.0-plugin.tar.gz` / `.zip` | plugin half with production `node_modules` |
| `dsh-ru-tts-service-0.3.0-linux-x86_64.tar.gz` | sidecar + `lib/libonnxruntime.so` |
| `dsh-ru-tts-service-0.3.0-windows-x86_64.zip` | sidecar + `onnxruntime.dll` |

### Linux x86_64

```bash
tar -xzf dsh-ru-tts-0.3.0-plugin.tar.gz
tar -xzf dsh-ru-tts-service-0.3.0-linux-x86_64.tar.gz
dsh plugin --profile <name> add "$PWD/dsh-ru-tts-0.3.0"
```

In the plugin's settings card set `Service binary` to
`$PWD/dsh-ru-tts-service-0.3.0-linux-x86_64/dsh-ru-tts-service` and
`ONNX Runtime` to the matching `lib/libonnxruntime.so`. Leave `Model bundle`
blank to download it from the card, or point it at an existing bundle.

### Windows x86_64 (preview)

```powershell
Expand-Archive .\dsh-ru-tts-0.3.0-plugin.zip -DestinationPath .
Expand-Archive .\dsh-ru-tts-service-0.3.0-windows-x86_64.zip -DestinationPath .
dsh plugin --profile <name> add .\dsh-ru-tts-0.3.0
```

Set `Service binary` to
`...\dsh-ru-tts-service-0.3.0-windows-x86_64\dsh-ru-tts-service.exe` and
`ONNX Runtime` to `...\onnxruntime.dll`. The ONNX Runtime DLL needs the
Microsoft Visual C++ 2015-2022 x64 runtime; install the redistributable if the
sidecar reports a missing DLL. The Windows artifact is cross-built from the
same source and is not yet exercised on a native Windows host.

## Install (development)

```bash
nix develop -c just build           # rebuild lib/ after changes
dsh plugin --profile <name> add .   # profile-side install
```

## Nix packages

```bash
nix build .#dsh-ru-tts          # → result/: the plugin half
nix build .#dsh-ru-tts-service  # → result/bin/dsh-ru-tts-service

# install the built plugin into a profile
dsh plugin --profile <name> add ./result
```

The plugin package rebuilds both halves from `src/` and ships the production
`node_modules` closure, so the store path is installable as-is (the checkout
works the same way after `just build`). The service derivation builds the
sidecar from `service/`, pins the RuVox crates by revision
(`cargoLock.outputHashes` in `nix/service.nix`) and wraps the binary with
`ORT_DYLIB_PATH` pointing at nixpkgs `onnxruntime` — override the variable to
run against another runtime. The model bundle is data, not a build input:
download it from the plugin's settings card, install one with RuVox
(`$XDG_DATA_HOME/ruvox/teratts`), or point `DSH_RU_TTS_BUNDLE` at a directory
that holds `manifest.json`.

## Model bundle

The engine reads a TeraTTSv2 bundle: `manifest.json` plus the model, config and
voice files (~410 MiB). The settings card's `Model bundle` section downloads
it from `https://github.com/xilec/RuVox/releases/download/teratts-models-v1` by
default, or from the `bundleUrl` you set, into `$XDG_DATA_HOME/ruvox/teratts`
(or the `bundlePath` you set). The tag matters: `releases/latest` also serves
the accent component and the plugin refuses that manifest as a component
mismatch.

The download runs in the Host, not in the page: it resumes a partial file,
checks every file's size and sha256 as it streams, and only then renames the
bundle into place with the manifest written last — a failed or cancelled
download leaves any previously installed bundle untouched.

### Neural accentuation

The TeraTTSv2 bundle stresses text with its dictionary. The optional
`ruaccent-nn` component replaces that with the RUAccent ONNX pipeline, which
handles homographs and context-dependent stress. The switch next to the
download action chooses what to install: `Without NN` (the bundle alone),
`Reduced (int8)` (~138 MiB) or `Full (fp32)` (~478 MiB). The component goes
next to the bundle, in `<dirname(bundlePath)>/ruaccent-nn`, always one variant
at a time; a combined download installs the bundle first and the variant right
after it. The `Neural accentuation` section reports which variant is
installed. Like the bundle, it streams into a staging directory, verifies every
file and is renamed into place only when complete; the previous variant keeps
working if a replacement fails.

`GET /api/ru-tts/bundle` reports progress for both components, `POST` starts a
download (`{"component":"accent","variant":"int8"}` for the accent component)
and `DELETE` cancels the running one.

### Diagnostics

The Host and the sidecar write one rotating log per profile,
`<profile>/ru-tts-logs/service.log`: the sidecar's stderr (service start, bundle
load, neural accentuation, synthesis requests and failures), and the download
lifecycle. A file rotates at
2 MiB and three files are kept. The sidecar logs at `info` by default with the
ONNX Runtime target quieted; `RUST_LOG` overrides the filter, for example
`RUST_LOG=debug` when an engine problem needs more detail.

## Reading settings

The settings card holds the reading preferences: voice, code blocks (brief or
full), English text (auto, native or narrated) and Markdown tables (read,
announce or skip). The `Model voice map` expander assigns those four values to
one `default` entry and to any chat model id; the model that produced an answer
selects its own entry, and the dock uses it for the take. A model id can be
picked from the chat catalog or typed manually.

The `Pronunciation dictionary` expander stores source words, the spoken form
with stress marks, and optional inflected forms. Entries are validated inline
and travel to the engine with every synthesis; the `Neural accentuation`
expander downloads the optional RUAccent component described above.

## Development
```bash
nix develop -c just install
nix develop -c just build
nix develop -c just test
nix develop -c just lint

# real engine check (built sidecar + installed bundle)
nix develop -c just service-build         # release binary (debug: service-build-debug)
nix develop -c just live-e2e
```

See [AGENTS.md](AGENTS.md) for the layout, architecture boundaries and gates.

## License and attribution

GPL-3.0-only — see [LICENSE](LICENSE). Third-party components and the model
license terms are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Text-to-speech powered by [TeraTTSv2 by TeraSpace](https://huggingface.co/TeraSpace/TeraTTSv2).
