# Progressive speech playback

## MODIFIED Requirements

### Requirement: Speak entry on finalized assistant messages

The browser half MUST contribute one action to every finalized assistant
message's action strip. Clicking it MUST stream the message's speakable text
through the plugin's streaming route, start playback as soon as the first frames
arrive, and keep streaming the rest while the opening plays. While the request
is establishing it MUST show a loading state; once playback exists, clicking
MUST pause or resume instead of synthesizing again. When the stream completes,
the player MUST continue on the completed audio so seeking and replay work.
Browsers that cannot read a streaming response MUST fall back to the history
route and behave as a single WAV.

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

### Requirement: Inline player

The player MUST offer play/pause and a draggable progress bar, and MUST pause
when it is dismissed (click outside or Escape) so no audio keeps playing without
visible controls. While a synthesis is still streaming, the progress bar MUST
reflect the audio received so far and MUST become seekable once the stream
completes.

#### Scenario: Dismissing the panel pauses playback

- **WHEN** the player is open and the user presses Escape
- **THEN** the panel closes and playback pauses

#### Scenario: Seeking after the stream completes

- **WHEN** the stream has completed and the user drags the progress bar
- **THEN** playback jumps to that position in the complete audio
