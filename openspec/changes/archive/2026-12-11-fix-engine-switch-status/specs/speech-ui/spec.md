# Delta: speech-ui

## ADDED Requirements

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
