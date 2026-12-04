## Context

Playback speed is a browser-local preference stored in `localStorage` and read at module load. The session dock renders that value immediately, then starts a `SpeechPlayer`. The constructor assigned `audio.playbackRate` before setting `audio.src` to a MediaSource object URL. The HTML media load algorithm resets `playbackRate` to `defaultPlaybackRate` when a source is attached; with the default of 1, the saved rate is discarded. The UI still shows the saved value, and only a later `setRate` call makes the audio follow it.

A browser check confirmed the sequence: a media element with `playbackRate = 1.5` reports `1` immediately after its `src` is assigned, and `1.5` after the setter runs again.

## Goals / Non-Goals

**Goals:**

- Make the saved speed effective on the first audible frame of every new take.
- Remove the duplicated, order-dependent rate assignment from the two player implementations.

**Non-Goals:**

- Persisting preferences differently or adding a new control.
- Changing volume, mute or pitch-preservation behavior.

## Decisions

- **One helper for rate application.** Add `applyRate(audio, rate)` next to `clampRate`, setting both `defaultPlaybackRate` and `playbackRate`. It is the single place that knows about the load-algorithm reset; both players call it. Rejected: leaving each player to remember both fields (the duplication that caused the bug).
- **Apply after the source is attached in `SpeechPlayer`.** The constructor keeps MediaSource setup as-is and calls the helper after `audio.src` is assigned. `setRate` calls the same helper. Rejected: only setting `defaultPlaybackRate` before `src` — correct per spec, but silently dependent on load timing; reapplying after `src` is robust to browser differences.
- **Use the helper for the audition player too.** `useAudioPlayer` sets the rate when it creates the element and in its preference effect. Rejected: leaving it untouched — its current order happens to work, but a future source change would reintroduce the same class of bug.
- **Lock with a fake media element.** The unit test emulates the spec's load reset in the `src` setter, instantiates the real `SpeechPlayer` and asserts the saved rate survives.

## Risks / Trade-offs

- The fake media element could drift from real browser behavior → the delta spec scenario describes the browser behavior, and the headless-browser repro was used to confirm it before the fix.
- `defaultPlaybackRate` changes can fire an extra `ratechange` event → neither player listens to it, so there is no observable UI effect.

## Migration Plan

No operator action: the fix is shipped with the browser bundle and takes effect on the next take. Rollback is a plain revert of the bundle.

## Open Questions

None.
