## ADDED Requirements

### Requirement: Engine settings resolution

The Host MUST resolve a settings section into an engine configuration where an
explicit `servicePath` or `bundlePath` is used verbatim, and blanks fall back in
this order: `DSH_RU_TTS_SERVICE`/`DSH_RU_TTS_BUNDLE`, the workspace build under
`service/target/{release,debug}`, and `$XDG_DATA_HOME/ruvox/teratts`. `voice`
MUST default to blank (meaning the bundle's first voice), `maxChars` to 4000 and
`timeoutMs` to 120000; non-positive budgets MUST be ignored in favour of the
default.

#### Scenario: Explicit path wins even when it does not exist

- **WHEN** the section sets `servicePath: /opt/bin/svc` and that file is absent
- **THEN** the resolved configuration still points at `/opt/bin/svc`, so the
  spawn error names the configured path instead of a silently substituted one

#### Scenario: Blank paths resolve to defaults

- **WHEN** the section sets no paths
- **THEN** the bundle resolves under `$XDG_DATA_HOME/ruvox/teratts` (or
  `~/.local/share/ruvox/teratts`) and the binary under the workspace build

### Requirement: One sidecar per Host process

The Host MUST start at most one sidecar process per binary/bundle/ORT/timeout
combination, reuse it across syntheses, and shut it down when the plugin is
disposed or the plugin's fiber stops. Changing any of those settings MUST start a
fresh process instead of retargeting the loaded one.

#### Scenario: Reuse across syntheses

- **WHEN** two syntheses run with the same configuration
- **THEN** both are served by the same process and the model is loaded once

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
- **THEN** the Host warms the engine, uses the bundle's first voice, and returns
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

The Host MUST strip presentation Markdown from the reply, MUST clamp the result
to `maxChars` (speaking the opening rather than refusing), and MUST reject text
that normalizes to nothing with `bad-request` before contacting the sidecar.

#### Scenario: Markdown is not spoken

- **WHEN** the text is `# Привет\n\n**мир**`
- **THEN** the sidecar receives `Привет\nмир`

#### Scenario: Empty speech is refused

- **WHEN** the text normalizes to whitespace only
- **THEN** the request fails with `bad-request` and the sidecar is not called

### Requirement: Voice selection

The Host MUST synthesize with the request's voice when present, else the
configured voice, else the bundle's first voice. When the bundle lists no voices,
the request MUST fail with `not-configured` and the configured `detail`.

#### Scenario: Per-request override

- **WHEN** the settings voice is `ru-default` and the request names `ru-other`
- **THEN** the sidecar is asked for `ru-other`

#### Scenario: Bundle without voices

- **WHEN** the engine reports no voices and no voice is configured
- **THEN** the request fails with `not-configured`

### Requirement: Status route

`GET /api/ru-tts/status` MUST answer `200` with a JSON view carrying `ready`,
`engine`, `bundlePath`, `voices`, `voice` and `detail`. It MUST answer `200` even
when the engine cannot start, putting the reason into `detail`, so the settings
UI can render instead of failing.

#### Scenario: Engine not ready

- **WHEN** the sidecar cannot be spawned
- **THEN** the status answer is `200` with `ready: false` and a non-empty
  `detail`, and no other route is required to succeed

### Requirement: Synthesis route

`POST /api/ru-tts/synthesize` MUST accept a JSON object with a non-empty string
`text` and an optional `voice`, and MUST answer `200` with `content-type:
audio/wav` and a complete WAV. Bad requests MUST answer `400`; engine
configuration failures (`not-configured`, `bundle-missing`, `service-not-found`)
`503`; timeouts `504`; other engine failures `502`. Non-POST methods MUST answer
`405`, bodies over 1 MiB or not JSON objects `400`.

#### Scenario: Successful synthesis

- **WHEN** the route receives `{"text":"Привет"}` and the engine is ready
- **THEN** it answers `200` with a WAV body starting with `RIFF`

#### Scenario: Missing text

- **WHEN** the body has no non-empty `text`
- **THEN** the answer is `400` with an error code and no synthesis is attempted

#### Scenario: Engine not configured

- **WHEN** the bundle path is invalid
- **THEN** the answer is `503` with code `bundle-missing`

### Requirement: Route authorization

Every route MUST rely on the WebServer's authentication admission, which
requires a valid browser credential by default, so a request from an
unauthenticated client is refused before the route handler runs.

#### Scenario: Unauthenticated request

- **WHEN** a request reaches a route without a valid browser credential
- **THEN** the WebServer answers with its admission status and the handler never
  touches the engine

### Requirement: Speech history records the local engine

`POST /api/ru-tts/recordings` MUST persist the synthesized audio together with
the engine identity and the voice used, and MUST return the WAV plus the
`x-ru-tts-recording` header carrying base64 `{recId, verId}`. Re-synthesis MUST
append a version to the same text node, and deleting a version MUST remove both
its index entry and its file. The history file route MUST serve only versions
present in the index.

#### Scenario: Read-aloud is archived

- **WHEN** a message is read aloud through the history route
- **THEN** the index contains the text with a version whose `model` is the
  engine identity and whose `voice` is the voice used

#### Scenario: Unknown version is not served

- **WHEN** the file route is asked for a version that is not in the index
- **THEN** it answers `404` and reads no file

### Requirement: Agent say tool

The `ru-tts-say` tool MUST synthesize through the same engine layer, write the
WAV into `<session cwd>/tts/`, return its `path`, `bytes` and `durationMs`,
and append the audio to the speech history. A failed archive MUST NOT fail the
tool.

#### Scenario: Tool produces a workspace file

- **WHEN** the tool runs with text and a session workspace
- **THEN** the WAV exists under `<cwd>/tts/`, the result carries its path and
  duration, and the history holds a matching version

#### Scenario: Archiving failure does not lose the file

- **WHEN** persisting the history entry fails
- **THEN** the tool still returns the written file and its duration
