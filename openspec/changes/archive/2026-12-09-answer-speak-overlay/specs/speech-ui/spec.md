## ADDED Requirements

### Requirement: Speak overlay at the start of visible answers

The browser half MUST render one flat speak button over the start of every
assistant message that is visible in the transcript as prose: the closing answer
of a Turn and any intermediate reply-bearing message, including a message before
an agent question and a message revealed by expanding a folded process. The
button MUST be anchored to the start of that message's own text, MUST not take
layout space, and MUST speak exactly that message's prose. Reasoning rows, Tool
calls, folded process members, command rows, context rows and user messages MUST
NOT receive the button.

The button MUST be invisible by default and MUST keep its hit area and its place
in the keyboard tab order while invisible. It MUST be revealed for about two
seconds when its message stops streaming while the message is visible in the
transcript, then fade out. A message already present when a session loads, and a
message revealed by expanding a folded process, MUST NOT flash. The button MUST
be revealed while the pointer is over its hit area and while it holds keyboard
focus, and MUST fade out when both leave. Playback, pause and failure MUST NOT
keep it visible on their own. On devices without a hover-capable pointer the
button MUST stay visible.

Activating the button MUST behave like the action-strip entry: the first
activation synthesizes and plays the message in the session dock, a later
activation pauses or resumes, and activating another message's button switches
the take. The overlay MUST expose the message identity in the DOM so the dock
can scroll to its source message.

#### Scenario: An intermediate answer owns its button

- **WHEN** a Turn shows an intermediate reply before a Tool call or an agent
  question
- **THEN** that message carries a speak button at its own start

#### Scenario: The closing answer owns its button

- **WHEN** a Turn finishes with a final answer
- **THEN** the final answer carries its own button at its start and the
  process-disclosure header carries no speak icon

#### Scenario: Completion flashes the button

- **WHEN** a streaming answer stops while the message is visible in the
  transcript
- **THEN** its button is visible for about two seconds without hover and then
  transparent

#### Scenario: Loaded history does not flash

- **WHEN** a session opens with answers that are already settled
- **THEN** their buttons start transparent

#### Scenario: An expanded process does not flash

- **WHEN** the user expands a folded process that contains an answer
- **THEN** the answer's button appears on hover or focus without flashing

#### Scenario: Hover reveals and leaving hides

- **WHEN** the pointer enters the button's hit area and then leaves while the
  button has no focus
- **THEN** the button is visible on entry and transparent after the pointer
  leaves

#### Scenario: Keyboard focus reveals

- **WHEN** the button receives keyboard focus
- **THEN** it is visible and Enter starts that message's take

#### Scenario: Playback does not pin the button

- **WHEN** the message is playing and the pointer and focus leave
- **THEN** the button becomes transparent while the dock keeps the transport

#### Scenario: A folded message has no button

- **WHEN** a reply row is folded into the process
- **THEN** that row carries no speak button

#### Scenario: Each button speaks its own message

- **WHEN** the user activates the button of an intermediate answer
- **THEN** the synthesis request carries that message's prose rather than the
  Turn's closing answer

## MODIFIED Requirements

### Requirement: Speak entry on finalized assistant messages

The browser half MUST contribute one action to every finalized assistant
message's action strip. Clicking it MUST stream the message's speakable text
through the plugin's streaming route, start playback as soon as the first frames
arrive, and keep streaming the rest while the opening plays. While the request
is establishing it MUST show a loading state; once playback exists, clicking
MUST pause or resume instead of synthesizing again. When the stream completes,
the player MUST continue on the completed audio so seeking and replay work.
Browsers that cannot read a streaming response MUST fall back to the one-shot
WAV route and behave as a single finished take.

#### Scenario: First click synthesizes and plays

- **WHEN** the user clicks the speak button on a long message and the engine is
  ready
- **THEN** the button shows the loading state, playback starts from the first
  frames, and the remaining audio keeps streaming into the player

#### Scenario: Second click toggles playback

- **WHEN** playback for the message already exists and the user clicks again
- **THEN** playback pauses or resumes and no new synthesis request is made

#### Scenario: Completed stream becomes seekable

- **WHEN** the stream ends
- **THEN** the player keeps the full audio, so the progress bar seeks and a
  completed take replays without synthesizing again
