# service-protocol Specification

## Purpose
The newline-delimited JSON contract between the Host and `dsh-ru-tts-service`: framing and
request ids, the method set, audio frames, stable error codes, the protocol revision
handshake and shutdown.
## Requirements
### Requirement: Request framing

The service MUST read one JSON object per line from stdin and MUST write one
JSON object per line to stdout. Each request object MUST carry a string `id` and
a `method`; the service MUST echo the same `id` on every response frame for that
request. Stdout MUST carry protocol lines only; diagnostics MUST go to stderr.

#### Scenario: Request and response ids match

- **WHEN** the Host writes `{"id":"7","method":"describe"}`
- **THEN** the answer line carries `"id":"7"` and no other request's frames
  interleave with it

#### Scenario: Unparsable line is answered, not fatal

- **WHEN** stdin carries a line that is not a JSON object
- **THEN** the service answers with `type: "err"`, `code: "bad-request"`, and
  keeps serving later requests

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

A streamed `done` frame MUST also carry `words`: the word timings of that
synthesis, each entry `{"start":…,"end":…,"start_char":…,"end_char":…}` with
media seconds and codepoint offsets into the request `text`, in reading order
and non-overlapping, `start < end`, the last `end` not beyond `duration_sec`.
The list MUST be derived from the same synthesis that produced the audio, MUST
map normalized-text ranges back to the request text, and MUST omit an entry
whose range cannot be mapped instead of clamping or inventing one. `words` MUST
be omitted or empty when the engine reports no timings and on a non-streamed
answer, so a Host built before this field keeps working; the field is additive
and does not change `protocol_version`.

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

#### Scenario: Streamed timings name the request text

- **WHEN** a `stream: true` synthesis of `"Цена 42 рубля."` completes
- **THEN** its `done` frame carries `words` whose `start_char`/`end_char`
  ranges index that exact string, so the second word's range covers `42` even
  though the engine spoke the expanded number

#### Scenario: Timings are ordered and inside the take

- **WHEN** a streamed answer carries `words`
- **THEN** every entry has `start < end <= duration_sec`, consecutive entries do
  not overlap, and `start` never decreases

#### Scenario: An unmappable word is dropped

- **WHEN** a normalized word's range maps outside the request text
- **THEN** that entry is absent from `words` and the rest of the list is
  unchanged

#### Scenario: An old Host ignores the field

- **WHEN** a Host that does not read `words` receives a `done` frame carrying it
- **THEN** the synthesis still succeeds with the duration it expects

### Requirement: Stable error codes

Failures MUST answer with `{"type":"err","code":…,"message":…}` using only
`bad-request`, `unsupported`, `bundle-missing`, `engine-failed`,
`voice-unknown`, `text-invalid`, `cancelled` and `shutting-down`. The message
MUST be safe to show to an operator.

#### Scenario: Unknown voice

- **WHEN** `synthesize` names a voice the bundle does not list
- **THEN** the answer is `err` with `code: "voice-unknown"`

#### Scenario: Missing bundle

- **WHEN** `warmup` runs with a bundle directory that has no valid manifest
- **THEN** the answer is `err` with `code: "bundle-missing"`

### Requirement: Cancellation

`cancel` MUST take a `target` request id and MUST answer `{"type":"ok",
"result":{"cancelled":bool}}` immediately, where `true` means a running
synthesis was signalled. A synthesis that observes the cancellation MUST end
with `err` and `code: "cancelled"` after the frames already produced.

#### Scenario: Cancel a running stream

- **WHEN** the Host sends `synthesize` with `stream: true` and then `cancel` for
  that request id
- **THEN** `cancel` answers `cancelled: true` and the synthesis ends with
  `err`/`cancelled` instead of `done`

#### Scenario: Cancel an unknown request

- **WHEN** the Host sends `cancel` for an id that is not running
- **THEN** the answer is `ok` with `cancelled: false`

### Requirement: Shutdown

`shutdown` MUST answer `{"type":"ok"}` once the jobs already queued have
finished, and then exit the process with status 0. Requests that arrive after
the shutdown request are not read; a client that kills the process first sees a
signal exit. `shutting-down` stays a reserved code for a request that races the
shutdown.

#### Scenario: Graceful shutdown

- **WHEN** the Host sends `shutdown`
- **THEN** it receives `ok` and the process exits with status 0

### Requirement: Protocol revision

The service MUST publish `protocol_version` in every `describe`/`warmup` result.
The Host MUST refuse to use a service whose revision it does not speak and MUST
report that refusal as `unsupported` instead of issuing engine calls.

#### Scenario: Revision mismatch

- **WHEN** `describe` reports a `protocol_version` the Host does not speak
- **THEN** the Host fails the call with `unsupported` and makes no synthesis
  request

#### Scenario: Handshake before the first engine call

- **WHEN** the Host issues its first `synthesize` on a fresh process
- **THEN** it has already verified the revision through a successful
  `describe` or `warmup` (whichever came first), and a mismatch stops it
  before any synthesis request reaches the engine

### Requirement: Per-call options in protocol v1

`synthesize` MUST accept `durationScale` and MUST reject a request that sets it
with `code: "unsupported"`, because the engine's synthesis options are fixed
when it loads.

#### Scenario: durationScale is refused

- **WHEN** `synthesize` carries `durationScale`
- **THEN** the answer is `err` with `code: "unsupported"`

### Requirement: User dictionary in the synthesis request

`synthesize` MUST accept an optional `dictionary` array of `{from, to,
forms?}` entries. The service MUST validate every entry with the RuVox
dictionary rules and MUST answer `bad-request`, before producing any audio,
when one is invalid. The service MUST install the accepted dictionary on the
pipeline before normalizing the request, for both WAV and streamed synthesis,
and MUST clear it when the array is absent or empty.

#### Scenario: Dictionary changes the synthesized text

- **WHEN** `synthesize` carries `{"from":"GitHub","to":"гитхаб"}`
- **THEN** the pipeline normalizes `GitHub` to `гитхаб` before synthesis

#### Scenario: Invalid dictionary entry is refused

- **WHEN** `synthesize` carries an entry whose `from` is `not a token`
- **THEN** the answer is `err` with `code: "bad-request"` and no audio frame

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

