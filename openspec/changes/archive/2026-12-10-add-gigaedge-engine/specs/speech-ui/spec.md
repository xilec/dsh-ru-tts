## ADDED Requirements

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

## MODIFIED Requirements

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
