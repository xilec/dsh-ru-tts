## Why

The current-word highlight latch is reset whenever the active take changes, so
continuous playback of several answers loses the highlight after the first one,
and the user has to enable it again in every session. Playback speed and volume
are already browser-wide personal preferences; the highlight should behave the
same way and show whenever the speech dock has an active take.

## What Changes

- Persist the highlight toggle as a browser-local preference beside playback
  rate and volume (`ru-tts.highlight`), default off.
- Apply the preference automatically to every take started in the speech dock,
  including auto-advance, `previous`/`next`, new DSH sessions and page reloads.
- Let the dock's highlight button set and clear that same global preference.
- Keep the paint lifecycle unchanged: one word, first-word fallback, no automatic
  scrolling, cleared on dock close, session switch, take error or missing
  `CSS.highlights`.

## Capabilities

### New Capabilities
- None

### Modified Capabilities
- `word-highlight`: the latched toggle becomes a persistent browser-wide
  preference applied whenever the dock shows a take.
- `speech-ui`: the dock's highlight button reflects and updates the shared
  playback preference.

## Non-goals

- Changing the paint, its style, alignment rules or the first-word fallback.
- Adding automatic scrolling when the preference is on.
- Adding a Host/profile settings field or changing the service protocol.
- Session-scoped or per-take highlight overrides.

## Impact

- `src/client/player-prefs.ts`: shared `highlight` preference and storage key.
- `src/client/speech-session.ts`: derive the effective paint latch from the
  preference on take start; toggling updates the preference.
- `tests/player-prefs.test.mjs`, `tests/speech-session.test.mjs`: persistence
  and cross-take/cross-session coverage.
- `openspec/specs/word-highlight/spec.md`, `openspec/specs/speech-ui/spec.md`:
  delta requirements.
