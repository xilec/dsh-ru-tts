# dsh-ru-tts-service

Local TTS sidecar spawned by the `@rutts/dsh-ru-tts` DeepSeek Harness plugin. It
hosts the selected engine — GigaEdge (default) or TeraTTSv2 — through the shared
engine contract (`tts-engine`) and the RuVox text normalization pipeline
(`tts-normalize`), and speaks newline-delimited JSON over stdin/stdout so one
model load serves every synthesis in a session.

The engines, the contract and the text pipeline are workspace members of the
RuVox repository, consumed as git dependencies pinned by revision: the text
behaviour and the audio come from the same code the RuVox desktop app ships,
golden fixtures included.

## Model bundle

The service never downloads anything. Pick the engine with `--engine` (or
`DSH_RU_TTS_ENGINE`; the default is `gigaedge`) and point it at that engine's
installed bundle directory (`manifest.json` plus the model files):

```sh
dsh-ru-tts-service --engine gigaedge --bundle /path/to/gigaedge
dsh-ru-tts-service --engine teratts --bundle /path/to/terattsv2
# or
DSH_RU_TTS_ENGINE=teratts DSH_RU_TTS_BUNDLE=/path/to/terattsv2 dsh-ru-tts-service
```

An unknown engine value exits with status 2 and lists the accepted ones.
GigaEdge bundles are ~220 MiB at 24 kHz; TeraTTSv2 bundles are ~410 MiB at
44.1 kHz and may carry the optional `ruaccent/` directory.

ONNX Runtime is loaded dynamically at runtime: `ORT_DYLIB_PATH` must point at
`libonnxruntime.so` unless it is already in the loader path. A missing bundle
is not fatal — `describe` reports `ready: false` with the expected path, and
`warmup` returns `bundle-missing`.

## Protocol

One JSON request per line, one or more JSON responses per line. Diagnostics go
to stderr only.

```json
{"id":"1","method":"describe"}
{"type":"ok","id":"1","result":{"protocol_version":1,"engine":"gigaedge-tts","ready":true,"ffmpeg_path":"/usr/bin/ffmpeg",...}}
```

Methods: `describe`, `warmup`, `synthesize` (`text`, `voice`, optional
`durationScale`, `stream`, `code_block_mode`, `english_reading` and optional
`dictionary` (`{from, to, forms?}` entries), `cancel`
(`target`), `shutdown`. Failures carry a
stable `code` (`bad-request`, `unsupported`, `bundle-missing`, `engine-failed`,
`voice-unknown`, `text-invalid`, `cancelled`, `shutting-down`).

Audio always arrives as `audio` frames followed by a terminal `done`:

- non-streaming `synthesize` — one frame with `format: "wav"` (a complete PCM16
  WAV file whose RIFF header carries the engine's real rate: 24 kHz GigaEdge,
  44.1 kHz TeraTTSv2) and `seq: 0`;
- `stream: true` — frames with `format: "pcm"` (raw 16-bit little-endian mono
  PCM at `sample_rate` from `describe`) as the engine produces them, `seq`
  counting from zero. `done` carries the total `duration_sec` and, for a
  streamed answer, the word timings of that synthesis.

`done.words` is an optional list of
`{"start","end","start_char","end_char"}` entries: media seconds plus
codepoint offsets into the request `text`, in reading order and
non-overlapping. The sidecar maps the engine's normalized-text ranges back
through the pipeline's character mapping, so a range names the source text
(a spoken "сорок два" maps to the written `42`), and drops an entry it cannot
map instead of clamping it. The field is additive: an empty list is omitted,
and a Host that does not read it keeps working.

`cancel` flips a flag the host turns into the contract's cancellation token: a
cancelled stream answers frames up to that point and then
`{"type":"err","code":"cancelled"}`.
Requests are executed in order on a worker thread, so `cancel` is read while a
synthesis is running; responses are written by a separate thread to keep frame
order.

`describe` reports `ffmpeg_path`: the absolute encoder path resolved from
`DSH_RU_TTS_FFMPEG` or `PATH` at startup, using the platform executable name
(`ffmpeg.exe` on Windows). The Host answers `encoder-missing`
when it is null. `code_block_mode` is `brief` (default) or `full` (alias
`read`), and `english_reading` is `auto`, `native` or `narrated`; both are
applied to the normalization pipeline before synthesis. `dictionary` carries
user pronunciation overrides; it is validated with RuVox's rules and installed
before normalization on both WAV and streamed synthesis. An absent or empty
array clears it, keeping the built-in readings; an invalid entry answers
`bad-request` before any audio frame.

`durationScale` is rejected with `unsupported` in protocol v1: the engine takes
its synthesis options at load time, so a per-request override needs an engine
API change first.

## Logging

The service installs a `tracing` subscriber that writes to stderr; stdout stays
reserved for protocol lines. The default filter is `info,ort=warn`: the service's own
lifecycle (start, synthesis requests, shutdown), engine load, neural
accentuation and synthesis failures are visible, while the ONNX Runtime crate's
session detail is not. `RUST_LOG` overrides the filter:

```sh
RUST_LOG=debug dsh-ru-tts-service --bundle /path/to/terattsv2
```

The plugin forwards stderr to its rotating log
(`<profile>/ru-tts-logs/service.log`, 2 MiB per file, three files) together
with the download lifecycle.

## Check

```sh
cargo test --manifest-path service/Cargo.toml
cargo clippy --manifest-path service/Cargo.toml --all-targets --no-deps -- -D warnings
```

The end-to-end protocol test needs a real bundle and ONNX Runtime; it skips
when they are not configured:

```sh
TERATTS_BUNDLE=/path/to/terattsv2 \
ORT_DYLIB_PATH=/path/to/libonnxruntime.so \
cargo test --manifest-path service/Cargo.toml --test engine
```

The service crate is a standalone Cargo package (`[workspace]` in
`service/Cargo.toml`): a checkout nested inside another Rust workspace, such as
the RuVox tree, must not join that workspace, and the explicit table keeps
`cargo test --manifest-path service/Cargo.toml` self-contained there.
