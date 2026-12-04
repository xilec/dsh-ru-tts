# Design

## Context

The current browser half owns one `StreamPlayer` per message. It decodes PCM16
chunks into a `PcmStream`, schedules WebAudio buffers, and renders a card pinned
inside the message row. The Host streams raw PCM16 from the sidecar and saves
the same frames as a WAV. Three constraints follow: the card depends on the
message component staying mounted, the WebAudio rate change resamples and
shifts pitch, and a listener has no session-level notion of "what is playing".

The target is a session-owned player: one active take, one dock, a queue of
answers, and a native browser media path that can time-stretch.

## Goals / Non-Goals

**Goals:**

- One full-width dock above the composer, opened pinned at playback start and
  persisting until unpinned, independent of message mounting.
- A queue of all speakable assistant answers with ordinal, excerpt, jump,
  next/previous, on-demand synthesis and forward auto-advance.
- Pitch-preserving speed on streamed and finished audio, with buffered seek.
- A visible buffered-ahead band and a working mute toggle.

**Non-Goals:**

- Word-level highlighting or per-sentence navigation.
- A remote control protocol for a player outside the browser.
- Downloading or transcoding the saved WAV in the browser.

## Decisions

### One session store owns the active take

`speech-session.ts` is an external store keyed by session id. It holds the
ordered queue derived from the Chat snapshot, the active message, the player
for each take that has been played, and the dock state. `SpeakAction` becomes a
thin entry that registers a message and asks the store to play it; the dock is
a `conversation.input.dock` occupant that renders the store. Because the dock
lives in the composer slot, virtualization or folding a message cannot remove
it, and the queue survives navigation.

### The dock is a full-width row above the composer

`conversation.input.dock` is the platform's declared full-width list above the
composer. It is the only slot that gives the player reserved layout space
outside the transcript, so the dock never covers text and never needs manual
coordinates. The identity row above the transport shows the ordinal, the
excerpt and the jump action; the transport reuses `PlayerBar`.

### Queue entries come from the Chat snapshot

The dock reads the session's Chat snapshot through `useChat`, collects finalized
assistant nodes in anchor order, deduplicates folded copies by message id and
keeps the speakable text. The queue is recomputed on snapshot changes; an
answer that disappears from the loaded window keeps its cached audio. Next and
previous move by one entry and synthesize on demand when no take exists. A
finished take advances forward only; backward movement is explicit, so the
listener stays in control. The excerpt is the first words of the answer; jump
uses a `data-ru-tts-message` anchor rendered by `SpeakAction` and
`scrollIntoView`.

### Opus in WebM, decoded by the browser

The Host runs `ffmpeg` as a per-request encoder. It spawns the encoder with
`-f s16le -ar <rate> -ac 1 -i pipe:0 -c:a libopus -b:a 48k -ar 48000 -f webm
-live 1 -flush_packets 1 pipe:1`, writes the synthesized PCM frames to its
stdin and pipes stdout to `POST /api/ru-tts/stream-opus`. The route still
accumulates PCM and saves the WAV exactly as before. The client feeds the
WebM chunks to a `MediaSource`/`SourceBuffer` attached to an `<audio>` element;
the element decodes Opus natively and `playbackRate` uses its time-stretcher, so
speed does not change pitch. Seeking clamps to the buffered end while the
stream is live; at end of the response the client appends the tail, calls
`endOfStream()`, sets `mediaSource.duration` to the buffered end and hands the
same element to the finished-take state.

Alternative rejected: mpv in the sidecar (the RuVox path). It preserves pitch
and matches the desktop app, but moves audio to the Host machine, silently
breaking a remote Web GUI, and raw PCM over a pipe cannot seek while the take is
still being synthesized.

Alternative rejected: `AudioWorklet` time-stretch in the browser. It keeps the
PCM path but adds a DSP implementation or a worklet dependency and repeats the
quality problem the native media stack already solves.

Alternative rejected: progressive `<audio src>` on a GET stream. The synthesis
request carries text in a POST body; presigned GET sessions would add server
state and lifecycle for no benefit over MSE.

### The encoder is discovered, not assumed

`ffmpeg` is a new runtime dependency. The service package wraps its own PATH
with a headless ffmpeg; the service resolves it at startup and reports the
absolute path in `describe`. The Host uses that path, so the plugin works from
any profile without the operator editing PATH. `DSH_RU_TTS_FFMPEG` overrides it
for development, and the first request without an encoder fails with
`encoder-missing` and a readable message instead of silently streaming raw PCM.

### Buffer-ahead, not an invented total duration

The stream has no known final duration. The track spans the audio received so
far; the filled part is the playhead, and a darker band runs from the playhead
to the buffered end. The band is the audio available to play: it shrinks when
playback catches up with synthesis and reaches zero exactly when a slow
generation stalls the voice. The readout keeps played / buffered.

## Risks / Trade-offs

- [Encoder failure] → the stream route fails before headers when `ffmpeg` is
  missing or exits early; the dock shows the same failure banner as synthesis.
- [MSE append errors] → chunks are appended sequentially with backpressure via
  `updateend`; a decode error tears the take down and reports it instead of
  leaving a silent player.
- [Per-message cached players] → each played answer keeps its media element and
  MSE buffer; the store caps the cache and drops the least recently used take.
- [Jump target unmounted] → the message anchor may be absent when the answer is
  outside the loaded window; the jump action is disabled with a hint instead of
  scrolling nowhere.
- [ffmpeg in Nix] → `ffmpeg-headless` is added to the dev shell and the service
  wrapper; the plugin test environment needs the same path through the service.

## Migration

The raw PCM route stays for recording and existing clients. The browser moves
to the Encoded route; no settings migration is required, and a player without
an encoder reports `encoder-missing` at first use.

## Reading preferences

The card gains a reading block before the audition. `voice` moves into it from
the engine fields; `codeBlockMode` (`brief` | `full`) and `englishReading`
(`auto` | `native` | `narrated`) mirror the RuVox `code_block_mode` and
`english_reading` settings, and `tableMode` (`full` | `announce` | `skip`) is
new. The three modes travel to the service in the synthesis request and are
applied to the pipeline before normalization, so streamed and one-shot takes
and the `ru-tts-say` tool share them.

Tables need plugin-side preprocessing because the pipeline sees Markdown, not
table structure. The Host detects a Markdown table block (header row plus a
`|---|` separator and its rows): `full` keeps the rows for the normalizer,
`announce` replaces the block with "Table follows" (localized by the engine
voice language), and `skip` removes it. Detection is line-based and does not
touch fenced code, so a pipe inside a code block is not mistaken for a table.
