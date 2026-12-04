## Why

A saved playback speed is already shown in the player controls when a new answer starts, but the audio advances at 1x until the speed field is edited. Assigning a source to a media element resets `playbackRate` to `defaultPlaybackRate`, so the value applied by the player constructor is lost before the first frame plays.

## What Changes

- Apply a playback rate to media elements through one helper that sets both `defaultPlaybackRate` and `playbackRate`, so attaching a source preserves the saved speed.
- Use the helper in the streamed session player and the audition player, at construction and on preference changes.
- Add a regression test that reproduces the media-element load reset and pins the saved speed on a fresh take.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `speech-ui`: a fresh take MUST play at the saved speed from its first audible frame, without waiting for the speed control to change.

## Impact

- `src/client/player-prefs.ts`, `src/client/speech-player.ts`, `src/client/use-audio-player.ts`.
- `tests/speech-player.test.mjs` (new) and the committed `lib/` build output.
- `openspec/specs/speech-ui/spec.md` gains one requirement and scenario.

## Non-goals

- Changing how playback preferences are stored, validated or displayed.
- Changing the 0.2x-3x range, the 0.1 step or the pitch-preservation behavior.
- Touching the Host plugin, the Rust service or the synthesis protocol.
