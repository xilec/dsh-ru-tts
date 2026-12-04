# Design — streaming playback

## Context

The sidecar protocol already carries `Response::Audio { seq, format, data }`
frames for `synthesize { stream: true }` and a terminal `done` with the total
duration (`service/src/protocol.rs`). The Host (`src/service.ts`) collects those
frames into `Pending.frames` and only returns them with the terminal `Ok`, which
is why the browser cannot start early. The browser currently calls the history
route and receives one WAV Blob.

The engine runs one synthesis at a time in the sidecar (single worker, queue),
so a streaming request occupies the engine exactly like the WAV request does.

## Decisions

### D1. Raw PCM16 in a chunked body, not WAV and not NDJSON

The transport is `content-type: audio/L16;rate=<rate>;channels=1` with raw
16-bit little-endian samples. A WAV container cannot be completed before the
sizes are known, and browsers do not play a growing WAV stream reliably; NDJSON
with base64 frames would add 33% and per-frame JSON parsing on the client for no
benefit. Raw PCM is what the frames already contain.

*Alternative considered:* progressive `audio/wav` (write a placeholder header,
patch it later) — players treat a chunked WAV without a valid length as
unseekable and some refuse to start; rejected.

### D2. Format information in headers before the body

`x-sample-rate` (and `x-channels`, `x-bits` for completeness) are written before
the first frame, so the client can create the audio context without parsing the
body. The terminal duration is not needed for playback (the client can compute
it from the byte count and the sample rate) and HTTP trailers are not exposed to
`fetch`, so nothing depends on a trailer.

### D3. WebAudio scheduling with a small lead

The client decodes each Int16 block into a `Float32Array`, copies it into an
`AudioBuffer` and schedules an `AudioBufferSourceNode` at
`max(currentTime + 0.05, nextStart)`; `nextStart` tracks the end of the previous
block so blocks are gapless. Blocks are small enough for a short start latency
(the sidecar emits per-segment frames) and large enough that scheduling overhead
does not starve playback.

Seeking is not offered during the stream: the total duration is unknown and
part of the audio is not decoded yet. Play/pause stops and resumes scheduling
without discarding decoded blocks.

### D4. Hand-off to the inline player at completion

The client accumulates the PCM bytes it received. When the response ends
normally, it builds a WAV file (44-byte header + PCM) as a Blob, stops the
WebAudio source and opens the existing `PlayerBar` on the Blob URL. Seeking,
replay and the progress bar then behave exactly as they do for the WAV route; no
second synthesis is needed.

*Alternative considered:* ask the Host for the finished WAV after the stream —
rejected, it would synthesize twice or duplicate the transfer.

### D5. History is written once, at completion, by the Host

With `save: true` (the default) the Host buffers the frames it forwards and
calls the existing `addVersion` after the last frame. The history entry appears
when the audio is complete, which keeps the history page free of empty or
truncated entries. A failed or cancelled stream persists nothing. The browser
does not need the recording ids for playback, so no extra round-trip or header
is required.

### D6. Cancellation follows the request

Disconnecting the response, or an explicit client abort, cancels the sidecar
request through the existing `cancel` path, and the engine stops between
chunks. The Host also stops forwarding and drops the buffered frames.

### D7. Fallback to the WAV route

If the browser lacks `ReadableStream` support for `fetch` bodies, or the stream
fails before the first byte, the client falls back to the history route and
behaves as today. A failure after playback started surfaces the usual error
affordance and stops the scheduled audio.

## Risks

- **Engine throughput below real time** would make playback stutter rather than
  hide behind a spinner. The current engine synthesizes faster than real time on
  the reference machine; the design accepts the stutter as the honest signal.
- **Memory:** the Host buffers the WAV for the history entry while streaming
  (a few MiB for a long reply). Bounded by the existing `maxChars` budget.
