# dsh-ru-tts-service

Local TTS sidecar spawned by the `@rutts/dsh-ru-tts` DeepSeek Harness plugin. It
hosts the TeraTTSv2 engine (`teratts`) and the RuVox text normalization
pipeline (`tts-normalize`), and speaks newline-delimited JSON over
stdin/stdout so one model load serves every synthesis in a session.

Both engine crates are workspace members of the RuVox repository, consumed as
git dependencies pinned by revision: the text behaviour and the audio come from
the same code the RuVox desktop app ships, golden fixtures included.

## Model bundle

The service never downloads anything. Point it at an installed TeraTTSv2 bundle
directory (`manifest.json` plus `models/` and `ruaccent/`):

```sh
dsh-ru-tts-service --bundle /path/to/terattsv2
# or
DSH_RU_TTS_BUNDLE=/path/to/terattsv2 dsh-ru-tts-service
```

ONNX Runtime is loaded dynamically at runtime: `ORT_DYLIB_PATH` must point at
`libonnxruntime.so` unless it is already in the loader path. A missing bundle
is not fatal — `describe` reports `ready: false` with the expected path, and
`warmup` returns `bundle-missing`.

## Protocol

One JSON request per line, one or more JSON responses per line. Diagnostics go
to stderr only.

```json
{"id":"1","method":"describe"}
{"type":"ok","id":"1","result":{"protocol_version":1,"engine":"terattsv2-distilled","ready":true,"ffmpeg_path":"/usr/bin/ffmpeg",...}}
```

Methods: `describe`, `warmup`, `synthesize` (`text`, `voice`, optional
`durationScale`, `stream`, `code_block_mode`, `english_reading`, `dictionary`), `cancel`
(`target`), `shutdown`. Failures carry a
stable `code` (`bad-request`, `unsupported`, `bundle-missing`, `engine-failed`,
`voice-unknown`, `text-invalid`, `cancelled`, `shutting-down`).

Audio always arrives as `audio` frames followed by a terminal `done`:

- non-streaming `synthesize` — one frame with `format: "wav"` (a complete PCM16
  WAV file) and `seq: 0`;
- `stream: true` — frames with `format: "pcm"` (raw 16-bit little-endian mono
  PCM at `sample_rate` from `describe`) as the engine produces them, `seq`
  counting from zero. `done` carries the total `duration_sec`.

`cancel` flips a flag the engine checks between chunks: a cancelled stream
answers frames up to that point and then `{"type":"err","code":"cancelled"}`.
Requests are executed in order on a worker thread, so `cancel` is read while a
synthesis is running; responses are written by a separate thread to keep frame
order.

`code_block_mode` is `brief` (default; announces a code block and skips its
lines) or `read` (speaks the lines; `full` is accepted as an alias). `english_reading` is `auto` (default),
`native` (asks the voice for English) or `narrated` (transliterates Latin prose
for a Russian voice).

`dictionary` is an optional array of `{from, to, forms}` entries; the service
validates each with the RuVox dictionary rules and answers `bad-request` for an
invalid one. Accepted entries replace the pipeline's user dictionary before
normalization, so they affect both WAV and streamed synthesis; an empty or
absent array keeps the built-in readings.

`describe` reports `ffmpeg_path`: the binary this process will use for Opus
streaming. It is resolved at startup from `DSH_RU_TTS_FFMPEG` or `PATH`; the
plugin answers `encoder-missing` when it is null.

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
