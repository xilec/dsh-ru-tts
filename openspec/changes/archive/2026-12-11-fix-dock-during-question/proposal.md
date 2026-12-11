# Keep the player visible while a question replaces the composer

## Why

When an assistant reply is followed by an `ask_user_question` tool call, the
browser replaces the composer card with the question panel. The composer is a
slot chain in overlay mode: the elected takeover stays mounted while the owner's
fallback — the input card and every `conversation.input.dock` entry, including
this plugin's session dock — is hidden with `display: none`. Playback continues,
because the take belongs to the session store rather than to a message row, but
the only player surface disappears until the question is answered, so the
listener has no pause, seek, next/previous or close control while the question
waits.

## What Changes

- The dock notices that its slot host has lost its layout and portals the same
  card into the visible composer seat, above the elected takeover. The take is
  neither restarted nor duplicated, and the dock remains the only player
  surface.
- When the takeover closes and the host lays out again, the card returns to its
  own slot above the input card with the same take, position and state.
- The e2e harness gains an `[[ask]]` model script, and a browser suite drives
  the pending-question case with a stubbed synthesis request.

## Non-goals

- No change to the question panel itself: its content, placement and election
  rules stay owned by the user-questions plugin.
- No change to the dock's normal geometry, controls, queue or state ownership.
- No Host, route, protocol or settings changes.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `speech-ui`: the session dock stays visible and usable while a composer
  takeover (a pending question or approval) hides the composer fallback.

## Impact

- `src/client/SpeechDock.tsx`, `src/client/styles.ts`.
- Tests: `tests/e2e/mock-llm/index.mjs` (`[[ask]]`), a new
  `tests/e2e/question-player.test.mjs`.
- No route, protocol or settings shape changes.
