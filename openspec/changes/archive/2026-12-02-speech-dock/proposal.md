# Speech dock

## Why

The pinned player is a fixed card anchored to one message. It covers the end of
a long reply, disappears when the message row is virtualized or folded, and it
cannot follow the listener across answers: each new take replaces the previous
one and unpinning is the only way to get the card out of the way. The card also
has no way to say which answer is playing, and speed changes on the WebAudio
path shift the voice pitch because WebAudio resamples instead of time-stretching.

## What Changes

- Replace the per-message pinned card with one session-level dock in the
  full-width row above the composer. It opens pinned at the start of playback,
  survives scrolling and message virtualization, never covers message text,
  and stays until the user unpins it.
- Give the dock a queue over every speakable assistant answer in the session:
  an ordinal and a short excerpt identify the playing answer, next/previous
  move through the queue, a missing answer is synthesized on demand, and the
  take advances to the next answer when it ends. A jump action scrolls the
  source message into view.
- Stream Opus in WebM from the Host and decode it in the browser with a media
  element, so playback rate is pitch-preserving; keep buffered seeking for the
  stream and the finished take.
- Make the buffered extent explicit: a darker band after the playhead shows the
  audio already received and available, so an underrun caused by a synthesis
  slower than the chosen speed is visible.
- Turn the speaker icon into a mute toggle: clicking it mutes and restores the
  previous volume, and the icon reflects the state.
- Add a reading block to the configuration card, before the audition: the voice
  selector moves into it, followed by code-block mode (brief/full), English
  reading (auto/native/narrated) and table mode (full/announce/skip), matching
  the RuVox reading settings and applying to every synthesis path, including the
  `ru-tts-say` tool.

## Impact

- Affected specs: `speech-ui` (modified inline player, added dock, encoded
  playback, buffer visibility, mute and reading preferences).
- Affected code: the Host stream route (new Opus route, ffmpeg discovery and
  lifecycle), the service `describe` payload and normalization settings, the
  browser stream player and session playback store, a new dock component and the
  inline player, the configuration card, player styles, locale copy, and the
  browser suites.
- New runtime dependency: `ffmpeg` (headless) for Opus encoding, discovered via
  the sidecar and overridable for development.
