## MODIFIED Requirements

### Requirement: Configuration card

The configuration card MUST render editable fields for `servicePath`,
`bundlePath`, `bundleUrl`, `onnxRuntimePath`, `voice`, `maxChars` and
`timeoutMs`, a readiness banner, and an audition button. The readiness banner
MUST show the status view's `detail` when the engine is not ready. The audition
MUST speak the sample sentence with the voice currently in the form, including
edits not yet saved. Saving MUST write the staged values through the settings
namespace; discarding MUST drop them.

The card MUST also render the bundle installation section from the download
status: when no bundle is installed it MUST offer a download action with the
transfer size, while a download runs it MUST show the phase, the current file and
a progress bar plus a cancel action, and when a bundle is installed it MUST show
the installed version and voice count with a re-download action. While the status
reports a running download the card MUST poll the status route about once per
second and MUST stop polling once the task leaves the running state. A failure
MUST be shown with the copy for its code and a retry action.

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

#### Scenario: Installed bundle

- **WHEN** the status reports `installed.present: true` with a version
- **THEN** the card shows the installed version and offers re-download
