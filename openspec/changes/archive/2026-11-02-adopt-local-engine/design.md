## Context

The repository already ships `dsh-ru-tts-service` (Rust, JSON-lines stdio) around
the RuVox engine crates, and the browser half from the original cloud fork works as a
tested UI. What is missing is the middle: the Host still builds a cloud request,
holds an API key and wraps raw PCM in a WAV container, so the engine the product
advertises is unreachable from the UI.

Constraints that shape the design:

- The engine model is ~391 MiB and loads in tens of seconds; loading it per
  request is not an option.
- The engine lives in another repository (RuVox) as pinned git crates, so the
  seam must be a process boundary that survives version skew.
- The plugin runs inside DSH's Host, which may reload a plugin in a live
  profile; anything the plugin started must be stoppable.
- Settings are Schemastery `Config` fields projected into a settings form; the
  browser half must not learn engine internals.

## Goals / Non-Goals

**Goals:**

- One long-lived sidecar per Host process, started on demand, stopped on plugin
  dispose, restarted after a crash.
- A request/response layer the Host can unit-test without a model: stub process
  speaking the real wire format.
- Settings that describe the local engine (paths, voice, budgets) and a status
  view that says whether synthesis can work right now and why not.
- Failure codes stable enough for the UI to map to English copy.

**Non-Goals:**

- Engine inference, text normalization rules or model download; those live in
  RuVox.
- Browser-side streaming playback; the UI asks for one WAV per message.
- Per-call engine tuning (`durationScale`); the engine's options are fixed at
  load, so the field is rejected until RuVox exposes a per-call API.
- Packaging the sidecar; flagged as a separate change.

## Decisions

### Sidecar process, not an in-process native addon

The engine is a Rust crate with its own ORT dependency. A Node native addon
would tie the plugin to a Node ABI, put a ~1 GiB model in the Host's address
space and survive plugin reloads as a leak. A child process gives crash
isolation and a restart path, at the cost of one serialization hop (a few
hundred kilobytes of base64 per reply, well below playback relevance).

Alternatives rejected: N-API addon (ABI fragility, memory lifetime); spawning a
CLI per request (model reload dominates latency); an HTTP server inside the
service (port management, auth, another attack surface).

### Newline-delimited JSON over stdio

One JSON object per line, `id` + `method` on requests, the same `id` on every
response frame. Stdout carries only protocol lines; diagnostics go to stderr.
There is no handshake beyond `describe`, which also reports the protocol
revision so a mismatched binary fails on the first call instead of mid
synthesis.

Alternatives rejected: length-prefixed binary framing (opaque to `jq`, harder to
stub); gRPC/JSON-RPC over sockets (connection lifecycle, ports).

### Handshake before engine calls; a timeout cancels

The protocol revision is verified before the first engine call: any successful
`describe` or `warmup` satisfies the handshake (both carry the revision), so a
status read or a voice lookup covers it and a cold synthesis costs two
round-trips instead of three. A mismatched binary fails before any synthesis. A timed-out synthesis is cancelled with
a raw `cancel` write rather than a request with its own timeout: that request
would wait behind the very job it should stop and cancel itself recursively.
The status route reads `describe` only and never loads the model. Both the
Host setting and the client share one 120 s default, imported from a single
constant.

### Client keyed by binary and bundle; config snapshot per operation

`getServiceClient` caches one client per `(binary, bundle, ORT lib, timeout)`
tuple, so a changed setting starts a fresh process (the old one loaded a
different model). Each operation reads the whole configuration once at its
start; no mid-flight retargeting.

### Explicit settings are authoritative

A configured `servicePath` or `bundlePath` is used verbatim; blanks fall back to
`DSH_RU_TTS_SERVICE` / `DSH_RU_TTS_BUNDLE`, then to the workspace build and
`$XDG_DATA_HOME/ruvox/teratts`. A user-supplied path that does not exist is
reported by the spawn error in the status view, not silently replaced. The first
implementation silently preferred any existing candidate over the configured
value; a test caught it and the rule is now explicit.

### Two normalization layers, one owner each

The Host strips presentation Markdown (`toSpeakableText`) and clamps to
`maxChars`; the service runs RuVox's pipeline for what actually gets spoken
(numbers, abbreviations, English words in Russian text). Duplicating RuVox rules
in TypeScript was rejected: they are golden-tested in RuVox and would drift.

### Complete WAV per reply in v1

The protocol streams PCM frames, but the browser player needs a seekable blob,
so the Host requests the non-streaming form: one `audio` frame with a complete
WAV plus `done`. Streaming is left to a later playback change; the service side
is already implemented and tested.

### English UI with an aliased Chinese seat

The platform's locale registration requires both seats; the plugin ships English
copy only, so `zh` re-exports the English dictionary instead of carrying a
half-translated UI.

## Risks / Trade-offs

- **Crash mid-request** → every pending request is rejected with
  `service-not-found`, the client drops the process, and the next request
  respawns it. Covered by a stub-process test.
- **Model load time looks like a hang** → the timeout is generous (120 s) and
  the status route does not trigger a load, so the settings card only queues
  behind a job that is already running.
- **A typo in a path surfaces late** → `describe` is cheap, runs on the status
  route and puts the sidecar's own message into `detail`, which the card shows.
- **Process left behind on plugin reload** → the plugin registers a dispose
  effect that shuts the shared client down.
- **Version skew with RuVox** → the revision is pinned; a protocol bump is a
  breaking change caught by the `describe` check.
- **`describe` before `warmup` says "not ready"** → correct but easy to
  misread; `just live-e2e` warms up first and the docs say so.

## Migration Plan

1. Deploy the new Host and browser halves together (same bundle).
2. Existing profiles keep their config file; the old cloud keys (`apiKeyEnv`,
   `baseUrl`, `model`, `style`, `voiceSamplePath`) are ignored, so the operator
   sets `bundlePath` (or installs the bundle at the default location) once.
3. Recordings written by the original cloud engine stay readable: the history stores the
   model string per version and does not interpret it.
4. Rollback is the previous plugin build; the sidecar is stateless apart from
   the model bundle it reads.

## Open Questions

- How the bundle is acquired (downloader with checksum vs operator-installed);
  the service already verifies `manifest.json` sizes and hashes.
- Whether RuVox will expose per-call synthesis options, which would bring
  `durationScale` back as a setting.
- Whether streaming playback (progressive player) is worth the added protocol
  surface in the UI.
