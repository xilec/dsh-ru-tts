# speech-ui Specification

## Purpose
What the browser half renders and does: the speak action and the answer overlay on
finalized assistant messages, the session dock, the engine status mirror, the
configuration card on the Plugins page and the speech-history settings page.
## Requirements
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

### Requirement: The dock survives a composer takeover

A composer takeover — a pending question, an approval, or any other entry
elected by the `conversation.composer` chain — MUST keep the player available.
While the takeover hides the composer fallback that owns the dock slot, the same
dock MUST render in the visible composer seat above the takeover card and MUST
remain the only player surface: no duplicate transport, no interrupted or
restarted take. When the takeover closes and the fallback lays out again, the
dock MUST return to its usual slot above the input card without closing or
restarting the take.

#### Scenario: A question interrupts an answer being read

- **WHEN** the agent asks a question through `ask_user_question` and the user
  starts reading the answer above the question panel
- **THEN** the dock is visible in the composer seat above the question panel,
  its transport accepts input, and the take keeps playing

#### Scenario: The question closes

- **WHEN** the question panel closes while the take is still open
- **THEN** the dock returns above the input card with the same take, position
  and playback state, and exactly one dock remains in the page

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

### Requirement: Saved speed applies to a fresh take

The saved playback speed MUST be in effect from the first audible frame of every new take, including the first take after a page reload. The player MUST preserve that speed when it attaches the media source, and a later speed change MUST still take effect immediately.

#### Scenario: First take after reload uses the saved speed

- **WHEN** the operator saved 1.5x earlier and starts a new answer after reloading the page
- **THEN** the answer advances at 1.5x from its first frame without touching the speed control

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

### Requirement: Model voice map

The configuration card MUST render a model voice map section before the audition
control. The map MUST list the `default` fallback entry plus every added LLM
model id, MUST let the operator select exactly one entry for editing, and MUST
render the selected entry's voice selector and normalizer preferences:

- code blocks: `brief` (announce the block) or `full` (read it);
- English text: `auto`, `native` (read Latin text in English) or `narrated`
  (render it in Russian);
- tables: `full` (read the rows), `announce` (say that a table follows and skip
  it) or `skip` (silent).

The whole map MUST be persisted as one JSON-string setting and saved with the
rest of the card; an invalid stored document MUST be reported without blocking
the other fields. Adding a model id MUST create an entry that copies the current
`default` entry, an existing id MUST NOT be overwritten by adding it again, and
the `default` entry MUST NOT be removable. On a fresh install the `default`
entry's voice MUST be the selected engine's default: `voice_2` for GigaEdge and
`ru_m5` for TeraTTSv2. A stored voice id the selected engine's bundle does not
offer MUST stay selectable and be shown as unavailable, so a switch never
silently drops the operator's value; the synthesis falls back to that engine's
default voice and then to the bundle's first voice. Every synthesis MUST use the
entry of the model that produced the answer and MUST fall back to `default` for
an unknown or absent model. The browser MUST resolve that model from the answer
record when the Chat projection carries it, otherwise from the Turn's single
usage route, and otherwise from the Session's selected model; a model key
without its own entry MUST resolve to `default`. Table handling selects between
reading, announcing and omitting Markdown table blocks before synthesis.

#### Scenario: Default entry on a fresh install

- **WHEN** no model map has been saved yet and the selected engine is GigaEdge
- **THEN** the card shows the `default` entry with the voice `voice_2`

#### Scenario: Default entry on a fresh TeraTTSv2 install

- **WHEN** no model map has been saved yet and the selected engine is TeraTTSv2
- **THEN** the card shows the `default` entry with the voice `ru_m5`

#### Scenario: A saved voice the engine does not offer

- **WHEN** the map's `default` entry still says `voice_2` after switching to TeraTTSv2
- **THEN** the picker keeps `voice_2` visible and marks it unavailable, and the
  synthesis speaks with `ru_m5`

#### Scenario: Adding a model copies the default entry

- **WHEN** the operator adds the model id `model-b` and the `default` entry reads
  full code blocks
- **THEN** the `model-b` entry starts with the same voice and modes and is
  selected for editing

#### Scenario: A model entry drives its own answers

- **WHEN** the `model-b` entry selects `ru_f1` and a finalized answer was
  produced with `model-b`
- **THEN** speaking that answer uses the `model-b` voice

#### Scenario: A projected-away model still selects its entry

- **WHEN** the Chat record of the closing `model-b` answer omits the model and
  its Turn has a single usage route for `model-b`
- **THEN** speaking that answer uses the `model-b` entry

#### Scenario: The Session model covers a record without a route

- **WHEN** neither the Chat record nor the Turn usage names the answer model
- **THEN** speaking uses the Session's selected model entry, or `default` when
  the Session has no selection

#### Scenario: Unknown model falls back to the default entry

- **WHEN** an answer's model has no entry in the map
- **THEN** speaking it uses the `default` entry's voice and modes

#### Scenario: Code blocks are announced by default

- **WHEN** a reply contains a fenced code block and the selected entry keeps the
  default `brief` mode
- **THEN** the spoken take announces the block instead of reading the source

#### Scenario: English is read natively

- **WHEN** the English preference is `native`, the selected engine is TeraTTSv2,
  and the reply contains English prose
- **THEN** the engine reads that prose in English rather than transliterating it

#### Scenario: Tables are announced

- **WHEN** a reply contains a Markdown table and the table preference is
  `announce`
- **THEN** the take says that a table follows and skips its rows

### Requirement: Reading playback

Speed and volume are browser-local playback preferences, not engine settings.
The configuration card MUST render a separate "Reading playback" group that
edits them, and they MUST stay global rather than per model. The audition
sample player MUST NOT own speed or volume controls; the session dock MUST keep
its own controls unchanged.

#### Scenario: Playback preferences are global

- **WHEN** the operator changes the speed in the card's reading playback group
- **THEN** every open player uses the new speed and the value survives a reload,
  and no model entry is involved

#### Scenario: The sample player keeps playback only

- **WHEN** the audition sample plays
- **THEN** it offers play and seek, and speed and volume are edited only in the
  reading playback group

### Requirement: Configuration card

The configuration card MUST render editable fields for `servicePath`,
`bundlePath`, `bundleUrl`, `accentUrl`, `onnxRuntimePath`, `maxChars` and
`timeoutMs`, the model voice map and reading playback sections, a readiness
banner, and an audition block. The banner MUST show the status view's `detail`
when the engine is not ready. The engine path and budget fields MUST be collapsed
under an "Engine settings" expander. The engine selector MUST render before that
expander. The model voice map, including Reading playback, and the pronunciation
dictionary MUST be collapsed under separate expanders with those names. When the
selected engine is TeraTTSv2, the neural accentuation switch MUST render next to
the bundle download action; GigaEdge MUST NOT render it. The Save action MUST
render above the audition block.
The audition MUST include an editable sample phrase field initialized to
the built-in Russian check phrase; an empty field falls back to that phrase.
The audition MUST speak the sample phrase with the saved settings and the voice
of the entry selected in the model voice map, so staged edits MUST be saved
before they are audible. The Add model control MUST be a searchable picker over
the Host's routable model catalog: it MUST show each model's id and provider,
filter by typed text, fill the id on selection, and still accept a manually
typed id when the catalog is unavailable. The voice selector MUST list the
selected bundle's voices, MUST keep a configured id the bundle does not offer
visible and marked unavailable, and MUST label the selected engine's default
voice (`voice_2` for GigaEdge, `ru_m5` for TeraTTSv2). The pronunciation
dictionary editor MUST put its add/edit form before the stored entries and
render those entries as compact rows (word, pronunciation, word forms) with
vertical column dividers, no arrow glyph, and icon-only edit and remove
controls; remove MUST delete the entry immediately. Saving MUST write the staged
values through the settings namespace; discarding MUST drop them.

The card MUST also render the bundle installation section from the download
status: when no bundle is installed it MUST offer a download action with the
transfer size for the selected engine's bundle, while a download runs it MUST
show the phase, the current file and a progress bar plus a cancel action, and
when a bundle is installed it MUST show that bundle's installed version and
voice count with a re-download action.

When the selected engine is TeraTTSv2, next to the download action the card MUST
render a three-position accentuation switch: no neural accentuation
(`Without NN`), the reduced variant (`int8`) and the full variant (`fp32`). The
download action MUST install the selected engine's bundle first when it is
missing and then, for the two variant positions, the chosen accent variant; a
single Host task runs at a time, so the accent task starts only after the bundle
task settles. The switch MUST reflect the installed accent variant until the
operator changes it. The bundle section MUST report whether a complete accent
variant is installed and which one, and MUST show that variant's progress and
cancel action while its task runs. While the status reports a running download
the card MUST poll the status route about once per second and MUST stop polling
once the task leaves the running state. A failure MUST be shown in the section
of the component that produced it, with the copy for its code and a retry
action.

#### Scenario: Audition uses the saved voice and phrase

- **WHEN** the user saves a selected voice and a custom sample phrase, then
  presses the audition button
- **THEN** the sample is synthesized with that saved voice and phrase

#### Scenario: Empty sample phrase falls back

- **WHEN** the sample phrase field is empty and the audition button is pressed
- **THEN** the built-in Russian check phrase is spoken

#### Scenario: Secondary settings start collapsed

- **WHEN** the configuration card opens
- **THEN** engine settings, model voice map (including Reading playback) and
  pronunciation dictionary content MUST be hidden, the engine selector is
  visible above them, the accentuation switch is present only for TeraTTSv2,
  and Save MUST render above the audition

#### Scenario: Add model searches the catalog

- **WHEN** the operator focuses the Add model field
- **THEN** the picker lists the routable models with their ids and providers,
  filters while the operator types, and fills the id on selection

#### Scenario: Dictionary rows remove with a cross

- **WHEN** the dictionary already has entries
- **THEN** the add form precedes compact word rows and the cross button removes
  the selected row immediately

#### Scenario: Voice picker lists the bundle voices

- **WHEN** the status view reports the bundle's voices
- **THEN** the card's voice selector lists those ids, with a default choice that
  inherits the selected engine's default voice (`voice_2` for GigaEdge, `ru_m5`
  for TeraTTSv2), instead of accepting a free-form id

#### Scenario: A configured voice the bundle does not offer

- **WHEN** the saved voice is not among the selected bundle's voices
- **THEN** the picker keeps it visible and marked unavailable, and the effective
  voice falls back to the engine default

#### Scenario: Not-ready banner explains why

- **WHEN** the status view reports `ready: false` with a detail
- **THEN** the card shows that detail next to the not-ready message

#### Scenario: No bundle installed

- **WHEN** the download status reports `installed.present: false`
- **THEN** the card offers the download action for the selected engine's bundle
  and does not claim the engine is ready

#### Scenario: GigaEdge bundle section

- **WHEN** the selected engine is GigaEdge
- **THEN** the bundle section shows the GigaEdge destination, its transfer size
  and installed version and voice count, and the accentuation block is absent

#### Scenario: Download progress

- **WHEN** the download status reports `state: running`
- **THEN** the card shows the phase, the current file, a progress bar and a
  cancel action, and refreshes the status until the task ends

#### Scenario: Download failure

- **WHEN** the status reports `state: failed` with a bundle error code
- **THEN** the card shows that code's message and a retry action

#### Scenario: Download without accentuation

- **WHEN** the switch is on `Without NN` and the user starts the download
- **THEN** the card starts the selected engine's bundle task and no accent task
  follows

#### Scenario: Bundle then accent

- **WHEN** the switch is on `Reduced (int8)` and the bundle is not installed
- **THEN** the card downloads the selected engine's bundle, waits for that task
  to settle, and then downloads the int8 accent variant

#### Scenario: Accent variant without a bundle download

- **WHEN** the bundle is installed and the switch is on `Full (fp32)`
- **THEN** the download action starts the fp32 accent task directly

#### Scenario: Switch mirrors the installed variant

- **WHEN** the status reports `accent.variant: "fp32"` and the operator has not
  touched the switch
- **THEN** the switch shows `Full (fp32)`

#### Scenario: Accent failure stays in its section

- **WHEN** an accent download fails with `bundle-component-mismatch`
- **THEN** the accent section shows that code's message and the bundle section
  is unchanged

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

### Requirement: Speech cache controls

The configuration card MUST render a separate "Speech cache" block with an age
field in days, a size field in MiB, the Host-reported cache usage (file count
and bytes) and a Clear cache action. The two fields MUST be staged and saved
with the other settings in the `ru-tts` namespace; the card MUST show the
30-day and 500 MiB defaults when nothing was saved. The Clear cache action MUST
call the Host's clear route, refresh the usage display and show a failure
message when the call fails. Cache copy MUST be English.

#### Scenario: Secondary settings start collapsed

- **WHEN** the settings card renders
- **THEN** the Speech cache block is collapsed beside the other secondary blocks

#### Scenario: Defaults appear on a fresh install

- **WHEN** no cache settings were saved
- **THEN** the age field shows 30 and the size field shows 500

#### Scenario: Clearing updates usage

- **WHEN** the operator activates Clear cache and the route succeeds
- **THEN** the displayed file count and byte usage become zero

#### Scenario: Clearing can fail visibly

- **WHEN** the clear route answers with an error
- **THEN** the card keeps the usage display and shows an English error message

### Requirement: Engine selector

The configuration card MUST render an engine selector before the "Engine
settings" expander, offering `GigaEdge TTS` (value `gigaedge`, the default) and
`TeraTTSv2` (value `teratts`). Changing the selection MUST save the `engine`
setting through the settings namespace, MUST re-read the status and bundle
views, MUST retarget the bundle section to the selected engine's destination and
source, MUST relabel the voice picker with the selected bundle's voices and
default, and MUST hide the accentuation block for GigaEdge. The card MUST state
that GigaEdge narrates Latin text. A stored `engine` value outside the two ids
MUST resolve to the default without blocking the other fields.

#### Scenario: Fresh install shows the default engine

- **WHEN** the card opens and no engine has been chosen
- **THEN** the selector shows `GigaEdge TTS` and the bundle section describes
  the GigaEdge destination

#### Scenario: Switching retargets the card

- **WHEN** the operator selects `TeraTTSv2`
- **THEN** the setting is saved, the bundle section shows the TeraTTSv2
  destination and source, the voice picker offers the TeraTTSv2 voices and
  `ru_m5` as the default, and the accentuation block appears

#### Scenario: GigaEdge Latin note

- **WHEN** the selected engine is GigaEdge
- **THEN** the card says that Latin text is narrated in Russian and offers
  TeraTTSv2 for native English reading

#### Scenario: Stale stored engine

- **WHEN** the stored value is neither `teratts` nor `gigaedge`
- **THEN** the selector shows `GigaEdge TTS` and the other fields keep their values

### Requirement: A settled bundle task refreshes readiness

When a bundle or accent download task leaves the running state, the card MUST
re-read the engine status mirror (`GET /api/ru-tts/status`), so the readiness
banner, the not-ready detail and the engine's voice list describe the bundle
that is now on disk. The card MUST NOT keep reporting the selected engine's
bundle as missing after the download that installed it, and no page reload
MUST be required to leave the not-ready state.

#### Scenario: A finished download clears the missing-bundle banner

- **WHEN** the selected engine's bundle download settles with the bundle
  installed
- **THEN** the status mirror is re-read and the card leaves its "not installed"
  banner without a reload

#### Scenario: A failed download or a reset still re-reads

- **WHEN** a download task leaves the running state as failed or back to idle
- **THEN** the status mirror is re-read, so the card shows the current engine
  state instead of the pre-download one

### Requirement: Audition follows the effective voice

The audition MUST speak with the effective voice of the selected engine: the
saved voice when that engine's bundle offers it, otherwise the engine default
and then the bundle's first voice. It MUST NOT send a saved voice the selected
bundle does not offer as an explicit request voice, because the Host forwards
an explicit request voice verbatim and the engine answers `voice-unknown`. When
the bundle's voices are not known yet the audition MUST omit the request voice
and let the Host resolve it.

#### Scenario: Saved voice belongs to the other engine

- **WHEN** the saved voice is a GigaEdge voice and the selected engine is
  TeraTTSv2
- **THEN** the audition speaks with `ru_m5` (or the bundle's first voice)
  instead of failing with `voice-unknown`

#### Scenario: Saved voice is offered

- **WHEN** the saved voice is among the selected bundle's voices
- **THEN** the audition asks for that voice explicitly

### Requirement: Highlight control reflects the shared playback preference

The dock's highlight button MUST read and write the same browser-wide
preference as playback rate and volume. While a take is active and the
browser supports CSS Custom Highlight, the button MUST report itself pressed
and the dock MUST expose `data-ru-tts-highlight="on"` whenever that
preference is on, including on the first take opened after a reload or a
session switch. Turning the preference off in the dock MUST persist so that
later takes open unpainted.

#### Scenario: First take after a reload honours the saved preference
- **WHEN** the user enabled the highlight in an earlier session and opens a take after reloading the page
- **THEN** the dock exposes `data-ru-tts-highlight="on"`, the button has `aria-pressed="true"` and the current word is painted

#### Scenario: Turning the preference off in the dock persists
- **WHEN** the user disables the highlight and later starts a take in another session
- **THEN** the dock exposes `data-ru-tts-highlight="off"` and no word is painted

