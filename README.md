# dsh-ru-tts

Local Russian text-to-speech for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
A speak action on every finalized assistant message, a session speech dock above
the composer, read-aloud for `.md` and `.txt` files opened in the right Sidebar
and a configuration card on the Plugins page, powered entirely by
the local engines from [RuVox](https://github.com/xilec/RuVox): **GigaEdge**
(the default, 24 kHz) and **TeraTTSv2** (44.1 kHz). No cloud API, no API key,
no GPU.


## How it fits together

```
browser (DSH Web UI)               Host (Node)                      sidecar (Rust)
┌────────────────────┐  WAV   ┌───────────────────────┐  JSON-lines  ┌───────────────────────┐
│ speak action       │ ─────► │ @rutts/dsh-ru-tts     │ ───────────► │ dsh-ru-tts-service    │
│ speech dock        │ ◄───── │ Web routes + ffmpeg   │ ◄─────────── │ engine + tts-normalize│
│ configuration card │ ─────► │ process supervision   │    audio     │ GigaEdge / TeraTTSv2  │
                     │        │ process supervision   │    audio     │ ONNX bundle           │
└────────────────────┘        └───────────────────────┘              └───────────────────────┘
```

- **Engines** — two implementations of one `tts-engine` contract: **GigaEdge**
  (default; 24 kHz, two voices, Russian with Latin narration) and **TeraTTSv2**
  (`teratts`; 44.1 kHz, ten voices, English read natively), plus the RuVox
  normalization pipeline. All are git dependencies developed in the RuVox
  repository, never copied here; the `engine` setting selects one.
- **Service** — one long-lived process per DSH profile: one model load, a
  synthesis queue, cancellation and graceful shutdown.
- **Reading aloud** — the speak action opens `POST /api/ru-tts/stream-opus`. The
  Host pipes the sidecar's PCM into ffmpeg and forwards a growing Opus/WebM file;
  the browser appends it to a media source, so playback starts before synthesis
  ends and speed changes preserve pitch. The session dock plays the answers:
  it identifies the answer, offers buffered seeking, rate, volume, mute,
  next/previous and a current-word highlight toggle, and advances at the end of a take. A browser
  without MediaSource falls back to the one-shot WAV route. Raw PCM
  (`POST /api/ru-tts/stream`) and complete WAV (`POST /api/ru-tts/synthesize`)
  routes remain; nothing is persisted.
- **Documents** — a `.md` or `.txt` preview reads aloud from a corner control or
  the `file` context menu. The browser reads the file through DSH's
  workspace-file face, so the plugin adds no file route; the player card docks to
  the right Sidebar's bottom edge with its height reserved on the panel.
- **Plugin** — Cordis Host plugin with status, streaming, synthesis and bundle-download
  Web routes plus the `ru-tts-say` agent tool. The browser half contributes a
  configuration card and one speak action per finalized assistant reply.

## Requirements

- Linux x86_64 for the Nix build; release sidecars are provided for Linux x86_64
  with glibc 2.30 or newer and for Windows x86_64 (preview).
- A model bundle for the selected engine, downloaded by the settings card from
  the RuVox release assets or pointed at a bundle installed by RuVox: GigaEdge
  (~220 MiB) or TeraTTSv2 (~410 MiB). The optional RUAccent neural accentuation
  component (~138 MiB) belongs to TeraTTSv2 and can be downloaded from the same
  card.
- Nix with flakes for the development environment. ffmpeg (headless) is used by the
  Host to encode streamed speech; the dev shell and the packaged service supply it.
- DeepSeek Harness `>=0.2.3-alpha.3 <0.3.0`.

## Prebuilt packages

A release carries one platform-independent plugin archive and a sidecar built
for the target platform. Both are named after the plugin release; the sidecar
binary reports its own crate version through `describe` (`service_version`).
The sidecar bundles ONNX Runtime 1.27.1 and the licenses it redistributes, but
not `ffmpeg` or the model bundle; install `ffmpeg` and let the settings card
download the bundle.

| Archive | Contents |
|---|---|
| `dsh-ru-tts-0.2.0-plugin.tar.gz` / `.zip` | plugin half with production `node_modules` |
| `dsh-ru-tts-service-0.2.0-linux-x86_64.tar.gz` | sidecar, `lib/libonnxruntime.so`, licenses |
| `dsh-ru-tts-service-0.2.0-windows-x86_64.zip` | sidecar, `onnxruntime.dll`, licenses |

### Linux x86_64

The sidecar is built on Debian bullseye, so it needs glibc 2.30 or newer and
`libgcc_s`; the bundled ONNX Runtime library additionally needs `libstdc++`.
No Nix or Rust toolchain is required.

```bash
tar -xzf dsh-ru-tts-0.2.0-plugin.tar.gz
tar -xzf dsh-ru-tts-service-0.2.0-linux-x86_64.tar.gz
dsh plugin --profile <name> add "$PWD/dsh-ru-tts-0.2.0"
```

In the plugin's settings card set `Service binary` to
`$PWD/dsh-ru-tts-service-0.2.0-linux-x86_64/dsh-ru-tts-service` and
`ONNX Runtime` to the matching `lib/libonnxruntime.so`. Leave `Model bundle`
blank to download it from the card, or point it at an existing bundle.

### Windows x86_64
Windows 10 or newer.

```powershell
Expand-Archive .\dsh-ru-tts-0.2.0-plugin.zip -DestinationPath .
Expand-Archive .\dsh-ru-tts-service-0.2.0-windows-x86_64.zip -DestinationPath .
dsh plugin --profile <name> add .\dsh-ru-tts-0.2.0
```

Set `Service binary` to
`...\dsh-ru-tts-service-0.2.0-windows-x86_64\dsh-ru-tts-service.exe` and
`ONNX Runtime` to `...\onnxruntime.dll`. The sidecar is cross-compiled with the
MSVC toolchain and links the C runtime statically, so it needs only Windows
system DLLs — no MinGW runtime and no redistributable of its own. The bundled
ONNX Runtime DLL needs the Microsoft Visual C++ 2015-2022 x64 redistributable.
Install `ffmpeg` and put `ffmpeg.exe` on `PATH`, or set `DSH_RU_TTS_FFMPEG` to
its absolute path, for streamed playback. Without it the speak action reports
`encoder-missing`; the `say` tool still returns WAV.

The archive is a preview: the binary is exercised under Wine and synthesizes
through the bundled ONNX Runtime DLL, but not yet on a native Windows host.

### Building the archives

```bash
nix develop -c just dist
gh release upload v<version> dist/*
```

`just dist` builds the plugin half with Nix, builds the GNU/Linux sidecar in
Docker on Debian bullseye, cross-compiles the Windows sidecar with `cargo-xwin`
and the MSVC toolchain, downloads the official ONNX Runtime 1.27.1 into
`tmp/ort/` and `tmp/ort-win/`, and writes the archives into the git-ignored
`dist/`. It fails when the GNU/Linux sidecar's glibc floor rises above 2.30,
when the Windows exe pulls in a MinGW runtime or the VC++ runtime (the archive
promises a binary that needs only Windows system DLLs), or when the Windows PE
carries a CodeView record that would break reproducibility, so a toolchain or
base-image change cannot quietly break the supported hosts.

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
run against another runtime. Model bundles are data, not build inputs:
download them from the plugin's settings card, install one with RuVox
(`$XDG_DATA_HOME/ruvox/gigaedge` or `$XDG_DATA_HOME/ruvox/teratts`), or point
`DSH_RU_TTS_BUNDLE` at a directory that holds `manifest.json`.

## Engines and model bundles

The `Engine` selector on the card picks one engine, and the sidecar restarts
with that choice; the default is GigaEdge. Each engine reads only its own
bundle: `manifest.json` plus the model, config and voice files — GigaEdge
(~220 MiB, 24 kHz, `voice_1` Female and `voice_2` Male) or TeraTTSv2
(~410 MiB, 44.1 kHz, ten voices including English ones). The `Model bundle`
section downloads the selected engine's bundle from its release tag
(`gigaedge-models-v1` or `teratts-models-v1`), or from the `bundleUrl` you
set, into `$XDG_DATA_HOME/ruvox/<engine>` (or the `bundlePath` you set). The
tags matter: `releases/latest` also serves the accent component and the plugin
refuses that manifest as a component mismatch.

GigaEdge speaks Russian and narrates Latin text letter by letter; TeraTTSv2 also
reads English natively. An upgraded profile starts on GigaEdge: until its
bundle is downloaded the status reports the missing bundle, a stored
TeraTTSv2 voice such as `ru_m5` falls back to `voice_2`, and an explicit
`bundlePath` still pointing at a TeraTTSv2 bundle answers a typed bundle error
naming that path. Select TeraTTSv2 to keep the previous setup.

The download runs in the Host, not in the page: it resumes a partial file,
checks every file's size and sha256 as it streams, and only then renames the
bundle into place with the manifest written last — a failed or cancelled
download leaves any previously installed bundle untouched.

### Neural accentuation

The TeraTTSv2 bundle stresses text with its dictionary. The optional
`ruaccent-nn` component replaces that with the RUAccent ONNX pipeline (it is
TeraTTSv2-only and hidden while GigaEdge is selected), which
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

The settings card holds the reading preferences: the engine selector, a voice
picker built from the selected engine's bundle voices (GigaEdge shows `voice_1`
Female and `voice_2` Male), code blocks (brief or full), English text (auto,
native or narrated) and Markdown tables (read, announce or skip). They are
global for now and travel to the sidecar with every synthesis path. The accent
control next to the bundle download installs the optional RUAccent component
described above and appears for TeraTTSv2 only.

## Speech cache

Replays of identical text are served from a profile-scoped WebM cache under
`<DSH_HOME>/profiles/<profile>/ru-tts-audio-cache/` (or
`<DSH_HOME>/ru-tts-audio-cache/` without a profile). The key hashes the raw
request text and the settings that change speech: engine, voice, model, the
markup form and budget (`format`, `budget`), the reply clamp (`maxChars`),
reading modes, dictionary and bundle identity. Concurrent identical requests share one
synthesis. The Speech cache block on the card sets the access-age limit
(30 days) and byte budget (500 MiB), shows usage and clears the store. Oldest
takes are evicted to 80% of the budget.

## Reading documents

The right Sidebar's text previews read `.md` and `.txt` files aloud. A corner
control sits over the document's top-left corner, out of the way until the
preview is hovered, the control is focused or its take is running; the `file`
context menu, on a preview path or a tree row, offers the same action and opens
a file that is not on screen yet. A non-collapsed selection inside the preview
is read alone; otherwise the whole file is read through the Session's
workspace-file reader, page by page and cut at 200 000 characters. `.md` files
travel as Markdown and `.txt` files as plain text, so a text file keeps its `#`
and `**`.

The document player is a card pinned to the bottom edge of the right Sidebar,
not a floating panel: it spans the Sidebar's full width in both the docked and
the fullscreen presentation. While it is open the Sidebar reserves the card's
height, so scrolling a long document to its end keeps the last line above the
card. The card carries the title, the playback status, play/pause, stop, the
buffered progress bar, a voice picker remembered per browser, the shared speed
and volume controls and close. One take is audible at a time: starting a
document pauses an assistant answer and the other way round, a second document
replaces the first, and closing the Sidebar, the preview or the card stops the
take.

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

Text-to-speech powered by [TeraTTSv2 by TeraSpace](https://huggingface.co/TeraSpace/TeraTTSv2)
and the [GigaEdge](https://github.com/xilec/RuVox) speech engine by Giga.
