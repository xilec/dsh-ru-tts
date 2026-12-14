## MODIFIED Requirements

### Requirement: Session speech dock

The player MUST be one session-level dock above the composer, matching the
width and horizontal position of the message input card while a speech take is
active. The dock MUST open at the
start of playback, stay mounted while the transcript scrolls or a message
row is virtualized or folded, and remain for as long as audio exists. It MUST
be the only player surface: there is no inline player beside the speak control
and no pin/unpin toggle. The dock MUST NOT close on click-outside.

The dock MUST identify the answer being played: its ordinal among the session's
speakable assistant answers, a short excerpt of its text, and an icon action
with a hover/focus hint that marks and scrolls to the word being spoken — the
first word when there is none — and warns when that message is not mounted. That
icon action MUST be the latched
current-word highlight toggle defined by the `word-highlight` capability, not a
one-shot jump: its hint MUST read "Highlight current word" while off and "Stop
highlighting" while on, its pressed state MUST be exposed through
`aria-pressed`, and the dock MUST expose `data-ru-tts-highlight` as `off`, `on`
or `unavailable`. The next and previous controls MUST show matching hints. The
dock MUST offer next and previous across all speakable
assistant answers in anchor order. A missing take MUST be synthesized when the
listener moves to it. A finished take MUST advance to the next answer
automatically; moving backwards MUST remain an explicit action. Moving through
the queue MUST NOT close the dock or interrupt it more than switching the take
requires. The dock MUST offer a close control; activating it MUST stop playback
and remove the dock, while the speak entries remain available for restarting.

#### Scenario: The dock survives scrolling

- **WHEN** the user scrolls the transcript or opens a folded turn during
  playback
- **THEN** the dock stays above the composer and the audio keeps playing

#### Scenario: Playing another answer

- **WHEN** the user presses next on the dock and the next answer has no audio
  yet
- **THEN** that answer is synthesized, plays in the same dock, and the dock stays
  open

#### Scenario: Highlight activation reaches the answer

- **WHEN** the user activates the highlight toggle and the playing answer has no
  timings yet
- **THEN** the first word is painted and scrolled into view and the toggle reports itself pressed

#### Scenario: The playing answer is not mounted

- **WHEN** the user activates the highlight toggle while the playing message is
  outside the loaded transcript
- **THEN** the dock shows the "not mounted" hint and no highlight is painted

#### Scenario: The queue ends

- **WHEN** the last answer in the queue finishes
- **THEN** playback stops and the dock stays open, with the play control reset
  to the start of the last take

#### Scenario: Close the player

- **WHEN** the user activates the close control on the dock
- **THEN** playback stops and the dock disappears
