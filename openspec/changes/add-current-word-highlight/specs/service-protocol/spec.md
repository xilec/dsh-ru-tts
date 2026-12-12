## MODIFIED Requirements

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
