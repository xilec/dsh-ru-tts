# local-engine-synthesis Specification

## Purpose
How the Host turns the plugin settings into a local TeraTTSv2 synthesis: path resolution,
one sidecar process per Host, text budgeting and voice selection, model warm-up on first
use, the route error vocabulary, crash recovery and the agent say tool.
## Requirements
### Requirement: Engine settings resolution

The Host MUST resolve a settings section into an engine configuration where an
explicit `servicePath` or `bundlePath` is used verbatim, and blanks fall back in
this order: `DSH_RU_TTS_SERVICE`/`DSH_RU_TTS_BUNDLE`, the workspace build under
`service/target/{release,debug}`, and the selected engine's data directory
(`$XDG_DATA_HOME/ruvox/gigaedge` for GigaEdge, `$XDG_DATA_HOME/ruvox/teratts`
for TeraTTSv2). Speech settings come from the per-model voice map (see below):
its `default` entry defines the voice and reading modes a synthesis without a
known answer model uses, and a fresh install's entry voice is the selected
engine's default (`voice_2` for GigaEdge, `ru_m5` for TeraTTSv2; empty means the
bundle's first voice). `maxChars` MUST default to 4000 and `timeoutMs` to
120000; non-positive budgets MUST be ignored in favour of the default. The map
lives in one JSON-string setting, and top-level `voice`/`codeBlockMode`/
`englishReading`/`tableMode` values written before the map existed MUST migrate
into its `default` entry.

#### Scenario: Explicit path wins even when it does not exist

- **WHEN** the section sets `servicePath: /opt/bin/svc` and that file is absent
- **THEN** the resolved configuration still points at `/opt/bin/svc`, so the
  spawn error names the configured path instead of a silently substituted one

#### Scenario: Blank paths resolve to defaults

- **WHEN** the section sets no paths and `engine` is `gigaedge`
- **THEN** the bundle resolves under `$XDG_DATA_HOME/ruvox/gigaedge` (or
  `~/.local/share/ruvox/gigaedge`) and the binary under the workspace build

#### Scenario: Blank paths on TeraTTSv2

- **WHEN** the section sets no paths and `engine` is `teratts`
- **THEN** the bundle resolves under `$XDG_DATA_HOME/ruvox/teratts`

### Requirement: One sidecar per Host process

The Host MUST start at most one sidecar process per
binary/bundle/engine/ORT/timeout combination, reuse it across syntheses, and
shut it down when the plugin is disposed or the plugin's fiber stops. Changing
any of those settings MUST start a fresh process instead of retargeting the
loaded one.

#### Scenario: Reuse across syntheses

- **WHEN** two syntheses run with the same configuration
- **THEN** both are served by the same process and the model is loaded once

#### Scenario: Engine change starts a fresh process

- **WHEN** the `engine` setting changes between two syntheses
- **THEN** the second synthesis reaches a new process rather than the loaded one

#### Scenario: Plugin dispose stops the child

- **WHEN** the plugin's effect scope is disposed
- **THEN** the sidecar receives `shutdown` and no child process is left running

### Requirement: Model warm-up

A cold sidecar MUST NOT make synthesis impossible. When the voice has to come
from the bundle, the Host MUST load the model through `warmup` before reading
the voice list. The status route MUST NOT load the model: it reports what the
process knows (identity, readiness, voices, why it is not ready) and the first
synthesis pays the load. The browser MUST NOT refuse a read-aloud solely
because the last status read reported the engine as not ready, and a successful
synthesis MUST refresh the status mirror.

#### Scenario: First read-aloud on a cold process

- **WHEN** the engine has not loaded the bundle and no voice is configured
- **THEN** the Host warms the engine, uses the selected engine's default voice
  when the bundle offers it (otherwise the bundle's first voice), and returns
  the WAV

#### Scenario: Status stays fast on a cold engine

- **WHEN** the status route runs before the model is loaded
- **THEN** it answers not-ready with the bundle detail and does not load the
  model

#### Scenario: Successful synthesis refreshes the status

- **WHEN** a synthesis or audition returns audio
- **THEN** the status mirror is re-read and the card shows the engine as ready

### Requirement: Crash recovery

A sidecar that exits unexpectedly MUST fail every pending request with the
`service-not-found` code, and the next request MUST spawn a new process rather
than leaving the engine permanently broken.

#### Scenario: Crash mid-request

- **WHEN** the sidecar exits while a synthesis is pending
- **THEN** that synthesis fails with `service-not-found` and a following request
  succeeds on a new process

### Requirement: Text preparation before synthesis

The Host MUST strip presentation Markdown from reply text by default, MUST clamp
a reply to `maxChars` (speaking the opening rather than refusing), and MUST
reject text that normalizes to nothing with `bad-request` before contacting the
sidecar.

A synthesis request MAY declare its text `format` and its `budget`. `format` MUST
be `markdown` (the default) or `text`: with `text` the Host MUST NOT apply the
Markdown reductions and MUST pass the text through unchanged, so characters such
as `#`, `*` or `|` reach the sidecar as written. `budget` MUST be `reply` (the
default) or `document`: with `document` the Host MUST clamp to
`DOCUMENT_MAX_CHARS`, which is 200 000 characters, instead of `maxChars`, so a
whole document is spoken rather than its opening. Both budgets MUST cut at a
sentence boundary when one lies in the second half of the budget, and both MUST
still reject text that normalizes to nothing.

#### Scenario: Markdown is not spoken

- **WHEN** the text is `# Привет\n\n**мир**`
- **THEN** the sidecar receives `Привет\nмир`

#### Scenario: Empty speech is refused

- **WHEN** the text normalizes to whitespace only
- **THEN** the request fails with `bad-request` and the sidecar is not called

#### Scenario: Plain text is not reduced

- **WHEN** the request carries `{"text":"# Привет","format":"text"}`
- **THEN** the sidecar receives `# Привет` with its characters unchanged

#### Scenario: A document read exceeds the reply budget

- **WHEN** a 100 000-character text is requested with `budget: document` and
  `maxChars` is 4000
- **THEN** the sidecar receives the whole text instead of its first 4000
  characters

#### Scenario: A document read is still clamped at its own budget

- **WHEN** a text longer than 200 000 characters is requested with
  `budget: document`
- **THEN** the sidecar receives a prefix of at most 200 000 characters ending at
  a sentence boundary near the budget

### Requirement: Voice selection

The Host MUST synthesize with the request's voice when present, verbatim and
without substitution. Otherwise it MUST use the voice of the entry the answer's
model resolves to when the selected engine's bundle offers it; when the bundle
does not offer it, the engine default (`voice_2` for GigaEdge, `ru_m5` for
TeraTTSv2) MUST be used when offered, and the bundle's first voice otherwise.
When the bundle lists no voices and the request names no voice, the request MUST
fail with `not-configured` and the configured `detail`. When the voice must come
from the bundle, the Host MUST warm the engine before reading the voice list.

#### Scenario: Per-request override

- **WHEN** the settings voice is `ru-default` and the request names `ru-other`
- **THEN** the sidecar is asked for `ru-other`

#### Scenario: Explicit voice is never substituted

- **WHEN** the request names `ru-other` and the selected bundle does not list it
- **THEN** the request fails with `voice-unknown` instead of falling back

#### Scenario: Saved voice the engine does not offer

- **WHEN** the saved voice is `ru_m5` and the selected engine is GigaEdge
- **THEN** the synthesis uses `voice_2` when the bundle offers it, else the
  bundle's first voice

#### Scenario: Bundle without voices

- **WHEN** the engine reports no voices and no voice is configured
- **THEN** the request fails with `not-configured`

### Requirement: Status route

`GET /api/ru-tts/status` MUST answer `200` with a JSON view carrying `ready`,
`engine`, `bundlePath`, `voices`, `voice` and `detail`. The `engine` field MUST
be the selected engine's contract identity even while the engine is cold, and
`voice` MUST be the effective voice after the selection rules above. It MUST
answer `200` even when the engine cannot start, putting the reason into
`detail`, so the settings UI can render instead of failing.

#### Scenario: Engine not ready

- **WHEN** the sidecar cannot be spawned
- **THEN** the status answer is `200` with `ready: false`, the selected engine's
  identity, and a non-empty `detail`, and no other route is required to succeed

#### Scenario: Cold GigaEdge status

- **WHEN** `engine` is `gigaedge` and the model has not loaded
- **THEN** the status view reports `gigaedge-tts` and the GigaEdge bundle path
  without loading the model

### Requirement: Synthesis route

`POST /api/ru-tts/synthesize` MUST accept a JSON object with a non-empty string
`text`, an optional `voice`, an optional `model` (the LLM model that produced the
answer), an optional `format` (`markdown` or `text`, default `markdown`) and an
optional `budget` (`reply` or `document`, default `reply`), and MUST answer `200`
with `content-type: audio/wav` and a complete WAV. Bad requests MUST answer
`400`; engine configuration failures (`not-configured`, `bundle-missing`,
`service-not-found`) `503`; timeouts `504`; other engine failures `502`. Non-POST
methods MUST answer `405`, bodies over 1 MiB or not JSON objects `400`. The
streaming routes MUST accept the same `model`, `format` and `budget` fields,
while this one-shot route MUST refuse `budget: "document"` with `400`
`bad-request`: a whole document is spoken on the streaming routes.

#### Scenario: Successful synthesis

- **WHEN** the route receives `{"text":"Привет"}` and the engine is ready
- **THEN** it answers `200` with a WAV body starting with `RIFF`

#### Scenario: Missing text

- **WHEN** the body has no non-empty `text`
- **THEN** the answer is `400` with an error code and no synthesis is attempted

#### Scenario: Engine not configured

- **WHEN** the bundle path is invalid
- **THEN** the answer is `503` with code `bundle-missing`

#### Scenario: A document request reaches the streaming routes

- **WHEN** a request carries `format: "text"` and `budget: "document"` on the
  PCM streaming or the encoded streaming route
- **THEN** the route accepts it and speaks the text with the plain-text
  preparation and the document budget

#### Scenario: The one-shot route refuses a whole document

- **WHEN** a request carries `budget: "document"` on the one-shot route
- **THEN** the answer is `400` with `bad-request` and no synthesis is attempted,
  because the document is spoken on the streaming routes

### Requirement: Per-answer model speech settings

Every synthesis request MAY name the LLM `model` that produced the answer. The
Host MUST resolve that model in the model voice map and apply the entry's
`voice`, `codeBlockMode`, `englishReading` and `tableMode`; an absent or unknown
model MUST resolve to the `default` entry. Both the one-shot WAV path and the
streaming paths MUST apply the same resolved entry, and a request `voice` MUST
still win over the entry's voice. The map is stored as one JSON string: a blank
or invalid document MUST degrade to the `default` entry rather than failing the
synthesis, and model entries MUST inherit omitted fields from `default`.

#### Scenario: A model entry speaks with its own settings

- **WHEN** the map's `model-b` entry selects `ru_f1`, full code blocks and
  narrated English, and the request carries `model: "model-b"`
- **THEN** the sidecar is asked for `ru_f1`, `code_block_mode: read` and
  `english_reading: narrated` on both the one-shot and streaming paths

#### Scenario: Unknown model falls back to the default entry

- **WHEN** the request carries a model the map does not list, or carries none
- **THEN** the synthesis uses the `default` entry's voice and reading modes

#### Scenario: A broken map does not silence the engine

- **WHEN** the stored map is not valid JSON
- **THEN** the Host uses the default entry derived from the legacy settings and
  the synthesis still runs

### Requirement: Route authorization

Every route MUST rely on the WebServer's authentication admission, which
requires a valid browser credential by default, so a request from an
unauthenticated client is refused before the route handler runs.

#### Scenario: Unauthenticated request

- **WHEN** a request reaches a route without a valid browser credential
- **THEN** the WebServer answers with its admission status and the handler never
  touches the engine

### Requirement: Agent say tool

The `ru-tts-say` tool MUST synthesize through the same engine layer and write
the WAV into `<session cwd>/tts/`. It MUST return its `path`, `bytes` and
`durationMs`. A write failure MUST fail the tool with a coded error.

#### Scenario: Tool produces a workspace file

- **WHEN** the tool runs with text and a session workspace
- **THEN** the WAV exists under `<cwd>/tts/`, the result carries its path,
  byte count and duration

#### Scenario: A failed write fails the tool

- **WHEN** the workspace file cannot be written
- **THEN** the tool reports the failure instead of a path

### Requirement: Streaming synthesis route

`POST /api/ru-tts/stream` MUST accept the same JSON body as the synthesis route.
It MUST answer `200` with `content-type: audio/l16` and the `x-sample-rate`
header, then forward the raw 16-bit little-endian mono PCM frames of the
synthesis in order while the engine is still producing them, so playback can
start before the synthesis finishes. While the response is open, a failure MUST
terminate the body without writing a complete stream; a failure before the first
frame MUST answer with the same error code and status the synthesis route uses.
Aborting the request MUST cancel the engine synthesis. Non-POST methods MUST
answer `405`, bodies over 1 MiB or not JSON objects `400`.

#### Scenario: Playback starts before the synthesis completes

- **WHEN** the route receives a long text and the engine is ready
- **THEN** the response headers arrive and audio bytes flow before the terminal
  frame, so a client can play the opening while the rest is synthesized

#### Scenario: Abort stops the engine

- **WHEN** the client aborts the request mid-stream
- **THEN** the Host cancels the sidecar synthesis and the engine returns to idle

#### Scenario: Failure ends the stream

- **WHEN** the engine fails after some frames were sent
- **THEN** the response ends without a complete stream and no audio is persisted

### Requirement: Encoded streaming synthesis route

`POST /api/ru-tts/stream-opus` MUST accept the same JSON body and admission as
the other synthesis routes. It MUST discover the ffmpeg binary from the service
description's `ffmpeg_path`, encode the synthesized PCM into a growing
Opus/WebM stream and forward the bytes as they arrive with `content-type:
audio/webm; codecs=opus`, `x-sample-rate` and `cache-control: no-store`. A
missing encoder MUST fail before the first byte with `encoder-missing`; an
encoder failure after the stream started MUST end the body without presenting
a complete take. When a cache key can be derived, a cache hit MUST be served
before any sidecar call, and a successful miss MUST store the completed take
after the encoder exits. A successful synthesis MUST run through the timed
engine path and keep its word timings with the stored take, and the response
MUST carry the take's cache key in `x-ru-tts-take-key` whenever one was
derived. A client disconnect MUST release its subscription to
the synthesis; when it is the last subscriber it MUST cancel the sidecar
synthesis and stop the encoder.

#### Scenario: The browser hears the opening while synthesis continues

- **WHEN** a long answer is requested through the encoded route
- **THEN** the response headers and WebM bytes arrive before the terminal
  sidecar frame and the player can append them immediately

#### Scenario: A disconnect stops both processes

- **WHEN** the last subscriber aborts the request mid-stream
- **THEN** the sidecar synthesis is cancelled and the encoder process is stopped

#### Scenario: A failed take is not persisted

- **WHEN** the encoder exits non-zero or the synthesis fails
- **THEN** no cache entry is committed and the incomplete body is not presented as complete

#### Scenario: Nothing is stored

- **WHEN** a take finishes or fails without a derivable cache key
- **THEN** no audio file is written by this route

#### Scenario: A successful take is reusable

- **WHEN** an encoded take finishes with a derivable cache key
- **THEN** a later identical request is served from the cache without synthesis

#### Scenario: A successful take carries its key and timings

- **WHEN** an encoded take with a derivable cache key completes with word timings
- **THEN** the response carries `x-ru-tts-take-key` with that key and the
  timings are stored beside the audio for the side-channel route

### Requirement: Word timings side channel

`POST /api/ru-tts/word-timings` MUST accept the same JSON body and admission as
the synthesis routes. It MUST resolve the same cache key as the encoded route.
When the take's timings exist in the cache, it MUST answer `200` with
`content-type: application/x-ndjson; charset=utf-8` and `cache-control:
no-store`, carrying one final line with the exact request text the sidecar
synthesized, the timings list and `complete: true`.

When the key is in flight, the route MUST subscribe to that shared synthesis
without starting another one and stream newline-delimited JSON updates as they
are published: after each chunk that produced words it MUST emit a line with
the cumulative `text`, `words` and `complete: false`, and when the take
completes it MUST emit a line with `complete: true` and end the response. A
subscriber that joins after some updates MUST receive the latest cumulative
timings immediately before waiting for further updates. An in-flight synthesis
that publishes no progress MUST still answer when it completes, using the
completed take's timings or the stored sidecar file. Every word on the wire
MUST be valid in reading order and inside the request text. The request text
MUST NOT appear in a URL or a header, and the route MUST NOT synthesize, encode
or write audio itself.

When there is neither a stored take nor an in-flight synthesis, when the
synthesis fails before any word was emitted, or when the take finishes without
any timed word, the route MUST answer `204` with no body. If the synthesis
fails after some partial lines were already sent, the route MUST end the
response without a `complete: true` line. Non-POST methods MUST answer `405`,
and bodies over 1 MiB or not JSON objects `400`. An unexpected internal failure
before any line was sent MUST answer `500` with code `internal` instead of
masquerading as a take without timings.

#### Scenario: A cached take answers from disk

- **WHEN** the route receives the body of a take that is cached with timings
- **THEN** it answers `200` with a single NDJSON final line (`complete: true`) carrying those timings and the sidecar receives no request

#### Scenario: An in-flight take is joined

- **WHEN** the encoded route is still synthesizing the same take and has produced words for an early chunk
- **THEN** the timings route emits a partial line (`complete: false`) before the synthesis finishes, starts no second synthesis, and ends with a final line (`complete: true`) when the take completes

#### Scenario: A late subscriber receives the current progress

- **WHEN** the timings route joins an in-flight take after some chunks already produced words
- **THEN** it immediately receives the latest cumulative timings before waiting for the next update

#### Scenario: No timings exist

- **WHEN** neither a stored take nor an in-flight synthesis exists for the body
- **THEN** the answer is `204` and the browser marks the first word

#### Scenario: A take stored without timings

- **WHEN** the cached take has no sidecar file
- **THEN** the answer is `204` rather than an empty timing list

#### Scenario: A failure after partial timings ends the stream

- **WHEN** the synthesis fails after an early update was sent
- **THEN** the response ends without a `complete: true` line

#### Scenario: Bad requests are refused

- **WHEN** the route receives a GET or a body without a non-empty `text`
- **THEN** it answers `405` or `400` respectively and touches no cache file

### Requirement: Pronunciation dictionary

The Host MUST read the `dictionary` settings field as a JSON array of
`{from, to, forms?}` entries and MUST validate every entry before synthesis
with the same rules the browser editor applies: `from` is one Latin or Russian
source token with internal hyphens, `to` is a non-empty spoken form of at most
256 characters with at most one `+` stress mark before a Russian vowel, and
`forms` are optional Russian inflected forms that no other entry owns. Entries
that fail validation MUST be dropped instead of failing the synthesis. The Host
MUST send the surviving entries to the sidecar on both `synthesize` and
streamed synthesis, and the sidecar MUST install them on the RuVox pipeline
before normalizing that request, so WAV and streamed playback share one
dictionary path. An empty dictionary MUST keep the built-in readings.

#### Scenario: A dictionary entry reaches both synthesis paths

- **WHEN** the section maps `GitHub` to `гитхаб` and the user reads text aloud
- **THEN** the WAV and the streamed PCM both carry the normalized form `гитхаб`

#### Scenario: An invalid hand-edited entry is ignored

- **WHEN** the JSON text carries an entry with a two-word source or a bad stress mark
- **THEN** the Host drops that entry, keeps the valid ones, and the synthesis still runs

#### Scenario: Empty dictionary keeps built-in readings

- **WHEN** the dictionary field is blank
- **THEN** the sidecar clears any installed user dictionary and the built-in normalization applies

### Requirement: Synthesis through the shared engine contract

The service SHALL hold a loaded engine as `Box<dyn tts_engine::StreamingEngine>`
and SHALL synthesize through `StreamingEngine::synthesize` only. It SHALL feed
the normalized text and the pipeline's spans unchanged as one `SynthesisInput`,
and SHALL NOT split text into segments, neutralize markup or pass a chunk
policy itself; those decisions belong to the engine.

The service SHALL report the engine identity, sample rate and voices from the
contract accessors, and SHALL derive `duration_sec` from the returned
`Summary` (samples divided by the sample rate). The JSON protocol and the frame
formats SHALL NOT change.

#### Scenario: Text reaches the engine with its spans

- WHEN the pipeline returns normalized text and spans for a request
- THEN the service passes them to the engine in one `SynthesisInput`
- AND no host-side segment planning runs

#### Scenario: The engine describes itself

- WHEN `describe` answers from a loaded engine
- THEN `engine`, `sample_rate` and `voices` come from the engine's contract
  accessors, and match the loaded bundle

#### Scenario: A pre-cancelled request stops before audio

- WHEN the cancellation flag is already set before the engine call
- THEN the contract's token starts cancelled, the call returns `cancelled`, and
  no audio frame is sent

#### Scenario: Cancellation between frames stops the stream

- WHEN `cancel` flips the flag while the stream is running
- THEN the sink stops forwarding at the next part, the engine returns
  `cancelled`, and the error frame closes the request

#### Scenario: A slow consumer cancels the rest

- WHEN writing a frame to the response channel fails
- THEN the service cancels the token and stops synthesizing the rest of the
  text

### Requirement: Engine selection

The Host MUST read an `engine` setting with the values `teratts` and `gigaedge`
(default `gigaedge`), MUST pass the selection to the sidecar as `--engine`
(falling back to `DSH_RU_TTS_ENGINE`), and MUST publish the selection's contract
identity (`terattsv2-distilled` or `gigaedge-tts`) in the status view. Changing
the setting MUST start a fresh sidecar process instead of retargeting the loaded
one. A stored value outside the two ids MUST resolve to the default without
blocking the other settings, and the status view MUST name the selected engine
even while the engine is cold.

#### Scenario: Default engine

- **WHEN** the settings section carries no `engine` value
- **THEN** the Host starts the sidecar with `--engine gigaedge` and the status
  view reports `gigaedge-tts`

#### Scenario: Switching engines restarts the sidecar

- **WHEN** the operator changes `engine` from `gigaedge` to `teratts`
- **THEN** the previous process is retired and the next request reaches a
  sidecar started with `--engine teratts`

#### Scenario: Stale stored value

- **WHEN** the stored `engine` is `terattsv2-distilled`
- **THEN** the Host uses `gigaedge` and the other fields keep their values

### Requirement: Progressive streaming chunks

Streaming synthesis (the PCM and encoded streaming routes; the one-shot WAV
route stays single-request) MUST split the prepared speakable text into
request-sized chunks so the sidecar never holds one job past its deadline. The
first chunk MUST use a shorter warm-up budget than the later chunks: its length
MUST be at most 120 characters, or `maxChars` when `maxChars` is smaller. Every
later chunk MUST be at most `maxChars` characters. Each chunk MUST prefer a
sentence end within its budget, then a line break, then a word boundary, then a
hard cut, and the chunks concatenated MUST equal the exact speakable text. As
the chunks are synthesized, every chunk's word timings MUST be shifted onto the
whole take's media clock and character offsets. After each chunk that produced
words the streamed synthesis MUST report the cumulative timings with
`complete: false`, and when the whole take is synthesized it MUST report the
final timings with `complete: true`.

#### Scenario: The first chunk finishes early

- **WHEN** the prepared text is longer than the warm-up budget and is streamed
- **THEN** the first sidecar request carries at most 120 characters (or `maxChars` when smaller), later requests stay within `maxChars`, and the concatenated requests equal the prepared text

#### Scenario: Warm-up budgets grow toward the full budget

- **WHEN** a streamed take needs more than two chunks
- **THEN** each warm-up chunk's budget grows toward `maxChars` (×4 per chunk) rather than jumping to `maxChars` right after the first chunk, so every request finishes within the audio already buffered

#### Scenario: Word timings advance as chunks arrive

- **WHEN** a streamed synthesis finishes its first chunk with timed words and later chunks add more
- **THEN** the Host reports cumulative timings with `complete: false` after each chunk and a final update with `complete: true`, with times and character offsets shifted onto the whole take

#### Scenario: Default chunking keeps the full budget

- **WHEN** the chunk splitter is called without a warm-up budget
- **THEN** the first chunk uses the full `maxChars` budget

