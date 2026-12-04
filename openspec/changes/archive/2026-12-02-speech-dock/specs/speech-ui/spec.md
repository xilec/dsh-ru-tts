## ADDED Requirements

### Requirement: Session speech dock

The player MUST become one session-level dock rendered in the full-width area
above the composer while a speech take is active. The dock MUST open pinned at
the start of playback, stay mounted while the transcript scrolls or a message
row is virtualized or folded, and remain until the user unpins it. Unpinning
MUST return playback to the inline player at the source message; the dock MUST
NOT close on click-outside while pinned.

The dock MUST identify the answer being played: its ordinal among the session's
speakable assistant answers, a short excerpt of its text, and an action that
scrolls the source message into view and warns with a hint when that message
is not mounted. The dock MUST offer next and previous across all speakable
assistant answers in anchor order. A missing take MUST be synthesized when the
listener moves to it. A finished take MUST advance to the next answer
automatically; moving backwards MUST remain an explicit action. Moving through
the queue MUST NOT unpin the dock or interrupt it more than switching the take
requires.

#### Scenario: The dock survives scrolling

- **WHEN** playback is pinned and the user scrolls the transcript or opens a
  folded turn
- **THEN** the dock stays above the composer and the audio keeps playing

#### Scenario: Playing another answer while pinned

- **WHEN** the user presses next on a pinned dock and the next answer has no
  audio yet
- **THEN** that answer is synthesized, plays in the same dock, and the dock stays
  pinned

#### Scenario: Jump to the source message

- **WHEN** the user activates the jump action for the playing answer
- **THEN** the message containing that answer is scrolled into view

#### Scenario: The queue ends

- **WHEN** the last answer in the queue finishes
- **THEN** playback stops and the dock stays open, pinned, with the play control
  reset to the start of the last take

### Requirement: Pitch-preserving speed

Streamed speech MUST be delivered as an encoded audio stream that the browser
decodes with a native media element, so changing the playback rate does not
change the voice pitch. The speed control MUST keep its 0.2x-3x range, 0.1 step
and mouse-wheel adjustment, and MUST apply to both the streamed take and the
finished take. Playback MUST seek within the buffered audio during synthesis, and
the player MUST expose the buffered extent while the stream is live.

#### Scenario: Speed on the stream keeps the pitch

- **WHEN** the user sets 1.5x while a synthesis is still streaming
- **THEN** playback continues at 1.5x with the same voice pitch

#### Scenario: Seeking within the live buffer

- **WHEN** the stream has delivered twelve seconds and the user seeks to six
  seconds
- **THEN** playback continues from six seconds without waiting for the synthesis
  to finish

### Requirement: Buffer-ahead visibility

The progress track MUST distinguish three extents: the played part, the audio
received but not yet played, and the not-yet-received remainder. The received
extent MUST be visible as a darker band after the playhead, so a synthesis that
cannot keep up with the chosen speed is visible as the band shrinking to zero.
The time readout MUST continue to show played and buffered time.

#### Scenario: The stream cannot keep up

- **WHEN** the playback speed outruns the synthesis
- **THEN** the playhead reaches the edge of the buffered band and the band is
  visibly exhausted

### Requirement: Mute control

The volume control MUST include a mute toggle: activating the speaker icon MUST
mute playback and change the icon, and activating it again MUST restore the
previous volume. The volume slider MUST keep working and the chosen volume MUST
persist across players and page reloads.

#### Scenario: Muting and restoring

- **WHEN** the user clicks the speaker icon while the take plays
- **THEN** the sound stops and the icon changes, and a second click restores the
  previous volume

### Requirement: Reading preferences

The configuration card MUST render a dedicated reading block before the
audition control. The block MUST contain the voice selector and the normalizer
preferences that affect how text is read:

- code blocks: `brief` (announce the block) or `full` (read it);
- English text: `auto`, `native` (read Latin text in English) or `narrated`
  (render it in Russian);
- tables: `full` (read the rows), `announce` (say that a table follows and skip
  it) or `skip` (silent).

The values MUST be saved with the rest of the card, used by every synthesis
(streamed, one-shot and the `ru-tts-say` tool), and forwarded to the service's
normalization pipeline. Table handling selects between reading, announcing and
omitting Markdown table blocks before synthesis.

#### Scenario: Code blocks are announced by default

- **WHEN** a reply contains a fenced code block and the card keeps the default
  `brief` mode
- **THEN** the spoken take announces the block instead of reading the source

#### Scenario: English is read natively

- **WHEN** the English preference is `native` and the reply contains English
  prose
- **THEN** the engine reads that prose in English rather than transliterating it

#### Scenario: Tables are announced

- **WHEN** a reply contains a Markdown table and the table preference is
  `announce`
- **THEN** the take says that a table follows and skips its rows
