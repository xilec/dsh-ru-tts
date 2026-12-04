## REMOVED Requirements

### Requirement: Speech history records the local engine

**Reason**: The audio cache serves every replay; the WAV history was a second
durable copy of the same audio and an uncapped source of disk growth. No
consumer outside this plugin used the recordings API.

**Migration**: Replays use `POST /api/ru-tts/stream-opus` and the cache. An
operator may delete an existing `ru-tts-recordings` directory manually.

## MODIFIED Requirements

### Requirement: Agent say tool

The `ru-tts-say` tool MUST synthesize through the same engine layer and write
the WAV into `<session cwd>/tts/`. It MUST return its `path`, `bytes` and
`durationMs`. A write failure MUST fail the tool with a coded error.

#### Scenario: Tool produces a workspace file

- **WHEN** the tool runs with text and a session workspace
- **THEN** the WAV exists under `<cwd>/tts/` and the result carries its path,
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
terminate the body without writing a complete stream; a failure before the
first frame MUST answer with the same error code and status the synthesis route
uses. Aborting the request MUST cancel the engine synthesis. Non-POST methods
MUST answer `405`, bodies over 1 MiB or not JSON objects `400`.

#### Scenario: Playback starts before the synthesis completes

- **WHEN** the route receives a long text and the engine is ready
- **THEN** the response headers arrive and audio bytes flow before the terminal
  frame, so a client can play the opening while the rest is synthesized

#### Scenario: Abort stops the engine

- **WHEN** the client aborts the request mid-stream
- **THEN** the Host cancels the sidecar synthesis and the engine returns to idle

#### Scenario: A failed stream writes no persistent audio

- **WHEN** the engine fails after some frames were sent
- **THEN** the response ends without a complete stream and no audio is persisted
