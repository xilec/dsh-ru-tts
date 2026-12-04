# Streaming synthesis route

## ADDED Requirements

### Requirement: Streaming synthesis route

`POST /api/ru-tts/stream` MUST accept the same JSON body as the synthesis route
plus an optional `save` boolean (default `true`). It MUST answer `200` with
`content-type: audio/l16` and the `x-sample-rate` header, then forward the raw
16-bit little-endian mono PCM frames of the synthesis in order while the engine
is still producing them, so playback can start before the synthesis finishes.
While the response is open, a failure MUST terminate the body without writing a
complete stream; a failure before the first frame MUST answer with the same
error code and status the synthesis route uses. Aborting the request MUST cancel
the engine synthesis. With `save` set, the Host MUST persist the assembled WAV
into the speech history after the last frame and MUST persist nothing when the
synthesis fails or the client disconnects. Non-POST methods MUST answer `405`,
bodies over 1 MiB or not JSON objects `400`.

#### Scenario: Playback starts before the synthesis completes

- **WHEN** the route receives a long text and the engine is ready
- **THEN** the response headers arrive and audio bytes flow before the terminal
  frame, so a client can play the opening while the rest is synthesized

#### Scenario: Abort stops the engine

- **WHEN** the client aborts the request mid-stream
- **THEN** the Host cancels the sidecar synthesis and the engine returns to idle

#### Scenario: Failure persists nothing

- **WHEN** the engine fails after some frames were sent
- **THEN** the response ends without a complete stream and the speech history
  gains no entry
