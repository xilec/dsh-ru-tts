## ADDED Requirements

### Requirement: Speak entry on finalized assistant messages

The browser half MUST contribute one action to every finalized assistant
message's action strip. Clicking it MUST synthesize the message's speakable text
through the plugin's history route and MUST open the inline player with the
returned audio. While the request is in flight the control MUST show a loading
state; once audio exists, clicking MUST play or pause instead of synthesizing
again.

#### Scenario: First click synthesizes and plays

- **WHEN** the user clicks the speak button on a message with speakable text and
  the engine is ready
- **THEN** the button shows the loading state, then the player opens and the
  audio starts playing

#### Scenario: Second click toggles playback

- **WHEN** audio for the message already exists and the user clicks again
- **THEN** playback pauses or resumes and no new synthesis request is made

### Requirement: Speak failures are visible and mapped

A failure MUST render a warning affordance whose tooltip is localized copy
chosen from the failure code. A message with no speakable text and an engine that
is not ready MUST be reported with their own copy rather than a generic error.

#### Scenario: Cold engine

- **WHEN** the user clicks the speak button before the model has finished
  loading
- **THEN** the synthesis is attempted (the Host loads the model) and, when it
  cannot, the failure copy names the engine problem

#### Scenario: Engine failure

- **WHEN** synthesis fails with `engine-failed`
- **THEN** the tooltip shows the synthesis-failed copy, and other codes map to
  their own copy (bad request, timeout, service start failure)

### Requirement: Inline player

The player MUST offer play/pause and a draggable progress bar, and MUST pause
when it is dismissed (click outside or Escape) so no audio keeps playing without
visible controls.

#### Scenario: Dismissing the panel pauses playback

- **WHEN** the player is open and the user presses Escape
- **THEN** the panel closes and playback pauses

### Requirement: Configuration card

The configuration card MUST render editable fields for `servicePath`,
`bundlePath`, `onnxRuntimePath`, `voice`, `maxChars` and `timeoutMs`, a
readiness banner, and an audition button. The readiness banner MUST show the
status view's `detail` when the engine is not ready. The audition MUST speak the
sample sentence with the voice currently in the form, including edits not yet
saved. Saving MUST write the staged values through the settings namespace;
discarding MUST drop them.

#### Scenario: Audition uses the unsaved voice

- **WHEN** the user types a voice id into the card and presses the audition
  button without saving
- **THEN** the sample is synthesized with that voice

#### Scenario: Not-ready banner explains why

- **WHEN** the status view reports `ready: false` with a detail
- **THEN** the card shows that detail next to the not-ready message

### Requirement: Status mirror

The browser half MUST read the status once per interaction batch, share one
in-flight read between concurrent callers, refresh after settings writes, and
publish a not-ready view when the read fails — a failed read MUST NOT claim the
engine is usable.

#### Scenario: Failed status read degrades to not ready

- **WHEN** `GET /api/ru-tts/status` fails
- **THEN** the mirror publishes a not-ready view instead of keeping the previous
  one

#### Scenario: Save refreshes readiness

- **WHEN** the user saves new engine paths
- **THEN** the status mirror is re-read and the banner reflects the new engine
  state

#### Scenario: Successful read-aloud refreshes readiness

- **WHEN** a read-aloud finishes, loading the model on a cold engine
- **THEN** the status mirror is re-read, so the card and the speak entry stop
  reporting the engine as not ready

### Requirement: English-only UI

Every user-facing string this plugin renders MUST come from its English locale
dictionary. Because the platform requires both locale seats, the Chinese seat
MUST fall back to the English dictionary rather than a partial translation.

#### Scenario: Chinese locale renders English copy

- **WHEN** the UI locale is Chinese
- **THEN** the plugin renders its English strings and no missing-key placeholder

### Requirement: Speech history page

The settings section MUST list recorded texts newest-first with their versions,
offer playback, re-synthesis and per-version deletion, and show an empty state
before the first recording. Re-synthesis MUST refresh the list with the new
version while keeping older takes.

#### Scenario: Empty history

- **WHEN** no speech has been recorded
- **THEN** the page shows the empty-state copy and offers no playback controls

#### Scenario: Re-synthesis keeps the old take

- **WHEN** the user re-synthesizes an existing entry
- **THEN** the list shows both versions with the new one first
