## ADDED Requirements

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
