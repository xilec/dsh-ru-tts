## MODIFIED Requirements

### Requirement: Configuration card

The configuration card MUST render editable fields for `servicePath`,
`bundlePath`, `bundleUrl`, `accentUrl`, `onnxRuntimePath`, `voice`, `maxChars`
and `timeoutMs`, a readiness banner, and an audition button. The readiness
banner MUST show the status view's `detail` when the engine is not ready. The
audition MUST speak the sample sentence with the voice currently in the form,
including edits not yet saved. Saving MUST write the staged values through the
settings namespace; discarding MUST drop them.

The card MUST also render the bundle installation section from the download
status: when no bundle is installed it MUST offer a download action with the
transfer size, while a download runs it MUST show the phase, the current file and
a progress bar plus a cancel action, and when a bundle is installed it MUST show
the installed version and voice count with a re-download action.

Next to the download action the card MUST render a three-position accentuation
switch: no neural accentuation (`Without NN`), the reduced variant (`int8`) and
the full variant (`fp32`). The download action MUST install the TeraTTSv2 bundle
first when it is missing and then, for the two variant positions, the chosen
accent variant; a single Host task runs at a time, so the accent task starts
only after the bundle task settles. The switch MUST reflect the installed accent
variant until the operator changes it. A separate accent section MUST report
whether a complete accent variant is installed and which one, and MUST show that
variant's progress and cancel action while its task runs. While the status
reports a running download the card MUST poll the status route about once per
second and MUST stop polling once the task leaves the running state. A failure
MUST be shown in the section of the component that produced it, with the copy
for its code and a retry action.

#### Scenario: Audition uses the unsaved voice

- **WHEN** the user types a voice id into the card and presses the audition
  button without saving
- **THEN** the sample is synthesized with that voice

#### Scenario: Not-ready banner explains why

- **WHEN** the status view reports `ready: false` with a detail
- **THEN** the card shows that detail next to the not-ready message

#### Scenario: No bundle installed

- **WHEN** the download status reports `installed.present: false`
- **THEN** the card offers the download action and does not claim the engine is
  ready

#### Scenario: Download progress

- **WHEN** the download status reports `state: running`
- **THEN** the card shows the phase, the current file, a progress bar and a
  cancel action, and refreshes the status until the task ends

#### Scenario: Download failure

- **WHEN** the status reports `state: failed` with a bundle error code
- **THEN** the card shows that code's message and a retry action

#### Scenario: Download without accentuation

- **WHEN** the switch is on `Without NN` and the user starts the download
- **THEN** the card starts the bundle task and no accent task follows

#### Scenario: Bundle then accent

- **WHEN** the switch is on `Reduced (int8)` and the bundle is not installed
- **THEN** the card downloads the bundle, waits for that task to settle, and
  then downloads the int8 accent variant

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
