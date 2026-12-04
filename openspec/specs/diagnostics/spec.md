# diagnostics Specification

## Purpose
Where the plugin's runtime evidence goes: the sidecar's tracing stream on stderr and the
profile-scoped rotating log that collects it together with the download lifecycle.

## Requirements

### Requirement: Sidecar diagnostics

The service MUST install a `tracing` subscriber that writes diagnostics to
stderr and MUST keep stdout reserved for protocol lines. The subscriber MUST
take its filter from `RUST_LOG` when that variable is set and MUST default to
`info,ort=warn`. At the default filter the service MUST surface engine events and its own
lifecycle, in particular the service start, the bundle load, the neural
accentuation load, synthesis requests, failures and shutdown.

#### Scenario: Engine events are visible by default

- **WHEN** the service loads a bundle that includes the accent component
- **THEN** stderr carries a line naming the loaded variant and its directory

#### Scenario: A synthesis request is recorded

- **WHEN** a non-empty synthesis request reaches the service
- **THEN** stderr carries a line naming the request id, the voice and the
  character count

#### Scenario: RUST_LOG overrides the filter

- **WHEN** the service starts with `RUST_LOG=debug`
- **THEN** the subscriber accepts debug events from every target

#### Scenario: Stdout stays protocol-only

- **WHEN** the service runs with diagnostics enabled
- **THEN** every stdout line remains a JSON protocol message

### Requirement: Rotating Host log

The Host MUST forward the sidecar's stderr and the download lifecycle to
`<profile>/ru-tts-logs/service.log`, falling back to the legacy home-level
directory when no profile is active. Each line MUST carry an ISO-8601
timestamp. The log MUST rotate before the active file exceeds 2 MiB and MUST
keep at most three files, dropping the oldest first. A log write failure MUST
NOT fail a synthesis, a download or a status request.

#### Scenario: Sidecar stderr reaches the file

- **WHEN** the sidecar writes a diagnostic line to stderr
- **THEN** `service.log` contains that line with a timestamp

#### Scenario: Download lifecycle is recorded

- **WHEN** a bundle download starts and finishes
- **THEN** the log contains the start and finish entries

#### Scenario: Rotation bounds the disk use

- **WHEN** the active file would exceed the size limit
- **THEN** it is rotated to the next archive and at most three files remain

#### Scenario: Broken log target is harmless

- **WHEN** the log directory cannot be created or written
- **THEN** the download and the synthesis still succeed
