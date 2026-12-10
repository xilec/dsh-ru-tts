## ADDED Requirements

### Requirement: Engine selection at startup

The service MUST accept `--engine <teratts|gigaedge>` and MUST fall back to
`DSH_RU_TTS_ENGINE`, then to `gigaedge`. The selection MUST fix the engine
constructor, the published identity and the declared sample rate for the whole
process lifetime; the protocol revision MUST stay 1 and no request MAY change
it. An unknown value MUST exit at startup with a diagnostic on stderr and a
non-zero status instead of answering protocol lines with a fallback engine.

#### Scenario: Default selection

- **WHEN** the process starts with no argument and no environment value
- **THEN** it loads GigaEdge and publishes `gigaedge-tts`

#### Scenario: Argument wins over the environment

- **WHEN** `DSH_RU_TTS_ENGINE=teratts` is set and the argument is `--engine gigaedge`
- **THEN** the process loads GigaEdge

#### Scenario: Unknown engine fails at startup

- **WHEN** the process starts with `--engine kokoro`
- **THEN** it exits non-zero with a diagnostic naming the accepted values and
  writes no protocol line

## MODIFIED Requirements

### Requirement: Engine description

`describe` and `warmup` MUST answer with `{"type":"ok","result":…}` where the
result carries `protocol_version`, `service_version`, `engine`, `ready`,
`sample_rate`, `voices` (each `{id, language}`), `ffmpeg_path` (`null`
or the absolute Opus encoder path) and `detail` (`null` or the reason the engine
is not ready). `engine` MUST be the selected engine's contract identity:
`engine_id()` after the model loaded and the selection's declared identity while
it is cold (`terattsv2-distilled` or `gigaedge-tts`). `sample_rate` MUST be the
engine's rate (`sample_rate()` after load, the selection's declared rate while
cold: 44100 or 24000). `describe` MUST NOT load the model; `warmup`
MUST load the bundle and answer with the same shape.

#### Scenario: Describe before the model is loaded

- **WHEN** the Host sends `describe` to a fresh process
- **THEN** the result has `ready: false`, the selected engine's identity and
  declared rate, empty `voices`, and `detail` explaining that the bundle is not
  loaded

#### Scenario: Warmup loads the bundle

- **WHEN** the Host sends `warmup` and the configured bundle is valid
- **THEN** the result has `ready: true`, the engine identity, the sample rate and
  at least one voice

#### Scenario: Cold GigaEdge describe

- **WHEN** the process was started with `--engine gigaedge` and the model has
  not loaded
- **THEN** the result reports `engine: "gigaedge-tts"` and
  `sample_rate: 24000`

### Requirement: Synthesis answers with audio frames and a terminal done

`synthesize` MUST answer with zero or more `{"type":"audio","seq":n,"format":…,
"data":<base64>}` frames followed by exactly one `{"type":"done",
"duration_sec":…}` frame. Without `stream`, the answer MUST be exactly one frame
with `format: "wav"` (a complete mono PCM16 WAV file) and `seq: 0`. With
`stream: true`, frames MUST carry `format: "pcm"` (raw 16-bit little-endian mono
PCM at the `sample_rate` from `describe`) with `seq` counting from zero. The WAV
frame's sample rate MUST equal the `sample_rate` from `describe` — 44100 for
TeraTTSv2 and 24000 for GigaEdge — and the header, byte count and duration MUST
describe that rate; the route MUST NOT reject an engine because of its rate.

#### Scenario: Non-streaming synthesis

- **WHEN** the Host sends `synthesize` without `stream`
- **THEN** it receives one `audio` frame whose bytes start with `RIFF`, then one
  `done` frame carrying the duration

#### Scenario: Streamed synthesis

- **WHEN** the Host sends `synthesize` with `stream: true`
- **THEN** it receives one or more `pcm` frames with increasing `seq`, then one
  `done` frame

#### Scenario: GigaEdge WAV frame

- **WHEN** the selected engine is GigaEdge and the Host synthesizes without
  `stream`
- **THEN** the WAV frame's header and `done` duration describe 24 kHz audio and
  the frame is not refused for its sample rate
