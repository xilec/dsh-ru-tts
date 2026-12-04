## ADDED Requirements

### Requirement: Streaming audio integrity

The browser half MUST reassemble the PCM16 byte stream across arbitrary transport
chunk boundaries. A chunk whose length is not a multiple of two MUST NOT drop a
sample: the trailing byte MUST be carried into the next chunk, and every decoded
sample MUST keep its original position in the stream. All received samples MUST
be played exactly once.

#### Scenario: Odd chunk boundary

- **WHEN** the transport delivers a chunk with an odd number of bytes and the
  next chunk follows
- **THEN** the player decodes the two chunks as one continuous sample stream and
  no sample is shifted or lost

#### Scenario: Many small chunks

- **WHEN** the transport splits the stream into chunks of one byte, two bytes and
  larger blocks
- **THEN** the decoded samples equal the original PCM stream

## MODIFIED Requirements

### Requirement: Inline player

The player MUST offer play/pause, a draggable progress bar and a time readout,
and MUST pause when it is dismissed (click outside or Escape) so no audio keeps
playing without visible controls. While a synthesis is still streaming, the
progress bar MUST span exactly the audio received so far, so the buffered extent
is visible, and MUST be seekable within that range; the readout MUST show the
played time and the buffered time. Dragging MUST reposition playback
immediately, including while more audio is still arriving and while paused.
When the stream completes, the player MUST continue on the completed audio.

The player MUST offer a speed control from 0.2x to 3x in steps of 0.1, adjustable
with the mouse wheel, and a volume control. A speed or volume change MUST apply
to the current playback; both values MUST persist across players and page
reloads. The player MUST open as a fixed floating overlay when playback starts,
so the page remains usable while the audio plays. The pin action MUST toggle
between that overlay and the inline panel. The overlay MUST keep the same
controls and MUST leave playback untouched when the page is scrolled or text is
selected. A pinned panel MUST NOT close on click-outside.

#### Scenario: Dismissing the panel pauses playback

- **WHEN** the player is open, unpinned, and the user presses Escape
- **THEN** the panel closes and playback pauses

#### Scenario: Seeking during the stream

- **WHEN** the stream has delivered twelve seconds of audio and the user drags
  the progress bar to six seconds
- **THEN** playback continues from six seconds without waiting for the stream to
  finish

#### Scenario: Seeking while paused

- **WHEN** streaming playback is paused and the user drags the progress bar
- **THEN** the position moves within the buffered range and playback resumes
  from that position on the next play

#### Scenario: Buffered extent is visible

- **WHEN** the stream has delivered only part of the reply
- **THEN** the track shows how much audio is buffered and the readout shows
  played / buffered

#### Scenario: Speed changes the current playback

- **WHEN** the user selects 1.5x while the audio plays
- **THEN** playback continues from the current position at 1.5x

#### Scenario: Speed wheel

- **WHEN** the pointer is over the speed field and the user scrolls
- **THEN** the speed moves by 0.1 in the scroll direction, clamped to 0.2x–3x

#### Scenario: Settings persist

- **WHEN** the user sets 0.8x and half volume and reloads the page
- **THEN** the next player starts at 0.8x and half volume

#### Scenario: Playback starts pinned

- **WHEN** the speak panel opens and the audio starts
- **THEN** the player is already the fixed overlay, and selecting text in
  another message keeps the audio playing

#### Scenario: Pin toggle returns to the inline panel

- **WHEN** the user unpins the player and then pins it again
- **THEN** the panel moves between the inline slot and the fixed overlay without
  interrupting playback

#### Scenario: Pinned panel ignores click-outside

- **WHEN** the panel is pinned and the user clicks outside it
- **THEN** the panel stays open

#### Scenario: Seeking after the stream completes

- **WHEN** the stream has completed and the user drags the progress bar
- **THEN** playback jumps to that position in the complete audio
