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
after the encoder exits. A client disconnect MUST release its subscription to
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
