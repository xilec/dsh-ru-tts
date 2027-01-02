## ADDED Requirements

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

## MODIFIED Requirements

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

#### Scenario: An in-flight take streams its timings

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
