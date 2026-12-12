## MODIFIED Requirements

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
derived. A client disconnect MUST release its subscription to the synthesis;
when it is the last subscriber it MUST cancel the sidecar synthesis and stop
the encoder.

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

## ADDED Requirements

### Requirement: Word timings side channel

`POST /api/ru-tts/word-timings` MUST accept the same JSON body and admission as
the synthesis routes. It MUST resolve the same cache key as the encoded route
and answer `200` with `content-type: application/json` and
`cache-control: no-store` when the take's timings exist, carrying the exact
request text the sidecar synthesized and the timings list. When the key is in
flight, the route MUST subscribe to that shared synthesis without starting
another one, and answer when the take completes and its timings are stored.
When there is neither a stored take nor an in-flight synthesis the route MUST
answer `204` with no body. The request text MUST NOT appear in a URL or a header,
and the route MUST NOT synthesize, encode or write audio itself. Non-POST
methods MUST answer `405`, and bodies over 1 MiB or not JSON objects `400`.
An unexpected internal failure MUST answer `500` with code `internal` instead of
masquerading as a take without timings.

#### Scenario: A cached take answers from disk

- **WHEN** the route receives the body of a take that is cached with timings
- **THEN** it answers `200` with those timings and the sidecar receives no request

#### Scenario: An in-flight take is joined

- **WHEN** the encoded route is still synthesizing the same take
- **THEN** the timings route waits for that synthesis, starts no second one, and
  answers when the timings are stored

#### Scenario: No timings exist

- **WHEN** neither a stored take nor an in-flight synthesis exists for the body
- **THEN** the answer is `204` and the browser keeps the jump behaviour

#### Scenario: A take stored without timings

- **WHEN** the cached take has no sidecar file
- **THEN** the answer is `204` rather than an empty timing list

#### Scenario: Bad requests are refused

- **WHEN** the route receives a GET or a body without a non-empty `text`
- **THEN** it answers `405` or `400` respectively and touches no cache file
