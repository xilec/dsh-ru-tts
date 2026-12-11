# Delta: speech-ui

## ADDED Requirements

### Requirement: The dock survives a composer takeover

A composer takeover — a pending `ask_user_question` question, an approval, or any
other entry elected by the `conversation.composer` chain — MUST keep the player
available. While the takeover hides the composer fallback that owns the dock
slot, the same dock MUST render in the visible composer seat above the takeover
card and MUST remain the only player surface: no duplicate transport, no
interrupted or restarted take. When the takeover closes and the fallback lays
out again, the dock MUST return to its usual slot above the input card without
closing or restarting the take.

#### Scenario: A question interrupts an answer being read

- **WHEN** the agent asks a question through `ask_user_question` and the user
  starts reading the answer above the question panel
- **THEN** the dock is visible in the composer seat above the question panel,
  its transport accepts input, and the take keeps playing

#### Scenario: The question closes

- **WHEN** the question panel closes while the take is still open
- **THEN** the dock returns above the input card with the same take, position
  and playback state, and exactly one dock remains in the page
