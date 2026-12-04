## Context

`POST /api/ru-tts/stream` writes raw PCM16 mono little-endian as the engine
produces it. The client reads the fetch body as chunks, and HTTP/TLS framing may
split anywhere, including in the middle of a 16-bit sample. `StreamPlayer`
currently decodes each chunk independently and schedules it on the WebAudio
timeline with `Math.max(nextStart, currentTime + 20 ms)`. Two defects follow: an
odd chunk shifts every later sample by one byte (audible as static), and a late
chunk leaves a hole. The same design also cannot seek or change rate, because
the only record of the audio is the scheduled sources themselves.

## Goals / Non-Goals

**Goals:**

- Byte-exact reassembly regardless of chunk boundaries.
- Seek within the buffered range while streaming, with an honest buffered time.
- Speed (0.2–3.0, step 0.1, wheel) and volume controls, persisted globally.
- A pinned fixed overlay that keeps the page usable during playback.

**Non-Goals:**

- Seeking beyond the buffered audio or predicting the final duration.
- WebAudio worklets or a native media pipeline.

## Decisions

### A carry byte in a dedicated `PcmStream`

`PcmStream` owns the odd trailing byte between appends, stores aligned samples
and offers a random-access read of a time range. It is plain TypeScript with no
WebAudio so node tests can pin the alignment down with odd chunk splits. The
player keeps the whole received stream in it; the WAV fallback still concatenates
raw bytes, so alignment is only a playback concern.

Alternative rejected: normalizing chunk boundaries in `SpeakAction` before the
player sees them. Every future consumer of the stream would have to repeat it.

### The player schedules from the buffer, not from the chunks

The player walks unread samples in ~0.25 s blocks, schedules them at the current
playback rate, and derives the playhead from an anchor (sample index + context
time). `seek()` stops the scheduled sources and starts again from the target;
`setRate()` does the same while preserving the playhead. A `GainNode` carries
volume, so volume changes never reschedule audio. `finish()` marks the end of
the stream; `drained()` then resolves when the playhead reaches the buffered end.

Alternatives rejected: one `AudioBufferSourceNode` per chunk with per-source
playback rate (rate changes would leave already-scheduled blocks at the old
rate), and `MediaElementAudioSourceNode` fed by `MediaSource` (fragmented MP4
would require an encoder in the Host).

### The track spans the received audio

While streaming, the progress track's duration is the received audio, the filled
part is the playhead and the readout says played / buffered. Dragging seeks
immediately within that range, including while more audio arrives. After the
stream completes, the same controls drive the finished WAV.

### Controls live in `PlayerBar`

Rate, volume and pin become optional props of the shared bar, so the audition
player gets rate and volume too and only the speak player gets pin. Rate and
volume are stored in `localStorage` (`ru-tts.rate`, `ru-tts.volume`) by a tiny
`player-prefs` module, with clamping on read.

### Pin is a fixed overlay

A pinned panel is `position: fixed` at the bottom-right with a raised layer; the
message keeps owning the component, so audio and state stay alive while the user
scrolls or selects text. Escape dismisses the panel in either state; click-outside dismisses it only while
it is unpinned. The player opens pinned, and the pin button returns it to the
inline panel and back.

## Risks / Trade-offs

- [The noise has a second source] → the GUI/live check streams a long reply and
  records chunk parities and the scheduling timeline; if artifacts remain, the
  next suspect is context suspension and is instrumented the same way.
- [Seeking while the engine is still synthesizing] → the seek target is clamped
  to the buffered samples, so it can never schedule silence as if it were audio.
- [Memory] → the received PCM is already retained for the WAV fallback; the
  player shares the same order of magnitude (a few MiB per long reply).
- [Speed changes pitch] → accepted, it is the standard behaviour of a speed
  control on a plain audio pipeline.

## Open Questions

None.
