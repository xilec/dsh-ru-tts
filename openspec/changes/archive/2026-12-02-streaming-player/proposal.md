## Why

Streamed speech occasionally breaks into loud static: the browser half treats
every HTTP chunk as an already-aligned block of PCM16 samples, so a chunk with
an odd length drops a byte and shifts every following sample by one byte. A late
chunk also starts a fresh block at the current time, leaving an audible hole.
The streaming player cannot be navigated at all — only the finished take is
seekable — and it has no speed, volume or pin controls, so the reader cannot
adjust playback or keep listening while working with the reply.

## What Changes

- Reassemble the PCM16 stream across arbitrary chunk boundaries, so no sample is
  dropped and no byte shift can reach the audio hardware.
- Play the stream from a retained sample buffer: seek within the audio received
  so far while the synthesis is still arriving, and report played and buffered
  time separately.
- Add playback controls to the player: speed from 0.2x to 3x in 0.1 steps
  (adjustable with the mouse wheel), volume, and a pin action that turns the
  panel into a fixed floating overlay so the page stays usable during playback.
- Persist speed and volume across players and reloads.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `speech-ui`: streaming audio integrity and the inline player controls.

## Impact

- `src/client/stream-player.ts`, a new `src/client/pcm-stream.ts`,
  `src/client/PlayerBar.tsx`, `src/client/SpeakAction.tsx`,
  `src/client/player-prefs.ts`, `src/client/styles.ts`,
  `src/client/locales.ts`, `src/client/BundleConfigCard.tsx`.
- `tests/pcm-stream.test.mjs`, the GUI e2e suite, README, CHANGELOG.
- No Host route, protocol or sidecar change.

## Non-goals

- Changing the synthesis itself or the sidecar stream format.
- A timeline/scrubber for audio that has not been synthesized yet.
- Persisting the pinned state or per-message speed/volume.
