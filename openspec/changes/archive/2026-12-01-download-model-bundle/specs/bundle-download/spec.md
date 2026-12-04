## ADDED Requirements

### Requirement: Bundle source resolution

The Host MUST resolve a bundle source as a base URL plus the fixed manifest name
`manifest.json`, where the configured `bundleUrl` overrides a built-in default
that points at the RuVox release assets. A source MUST use `https:`; `http:` MUST
be accepted only when the host is a loopback address. A blank `bundleUrl` MUST
fall back to the default. The destination MUST be the resolved `bundlePath`
(blank resolves RuVox's data directory), and the downloader MUST NOT read the
destination until the source has been validated.

#### Scenario: Default source

- **WHEN** the operator starts a download with a blank `bundleUrl`
- **THEN** the Host fetches `manifest.json` from the built-in RuVox release base

#### Scenario: Plain HTTP is refused

- **WHEN** `bundleUrl` names an `http:` host that is not loopback
- **THEN** the start route answers `400` with code `bundle-source-invalid` and no
  request leaves the Host

### Requirement: Manifest validation

The downloader MUST parse the fetched manifest, MUST enforce its
`format_version`, and MUST reject the manifest before any file request when an
entry has a missing or empty `path`, a path that is absolute or escapes the
bundle directory, a duplicate `path`, a missing or empty `asset`, an asset name
containing `/`, or a non-hex `sha256`. A rejected manifest MUST leave the
destination and the staging directory unchanged.

#### Scenario: Traversal is rejected

- **WHEN** a manifest lists `../../etc/passwd`
- **THEN** the start route reports `bundle-manifest-invalid` and no file is
  requested

#### Scenario: Format version mismatch

- **WHEN** a manifest declares a `format_version` the engine does not accept
- **THEN** the download is refused with code `bundle-manifest-invalid`

### Requirement: Download planning

The downloader MUST plan each manifest file as skip, reuse or fetch: skip when
the destination already holds the file with the recorded size and sha256, reuse
when the staging directory holds a file whose recorded size and sha256 match,
and fetch otherwise. Planning MUST NOT delete files that are already valid.

#### Scenario: Retry after an interruption

- **WHEN** a previous run left a verified file in the staging directory and a
  `.part` file for another entry
- **THEN** the next run re-uses the verified file and resumes the `.part` file

#### Scenario: Installed bundle is kept

- **WHEN** the destination already holds a complete bundle and the operator
  starts a download of the same version
- **THEN** the plan fetches nothing and the download finishes without touching
  the installed files

### Requirement: Transfer with verification

Each file MUST be streamed to the staging directory while its byte count and
sha256 are computed, and MUST be accepted only when both match the manifest. A
mismatch MUST remove the staged file and fail the download with code
`bundle-integrity-failed`. A resumed transfer MUST send a range request and MUST
append only when the server answers `206`; otherwise the Host MUST restart that
file from zero.

#### Scenario: Checksum mismatch

- **WHEN** a downloaded file hashes to a value other than the manifest's
- **THEN** the download fails with `bundle-integrity-failed` and the staged file
  is removed

#### Scenario: Range ignored by the server

- **WHEN** a resumed request receives `200` instead of `206`
- **THEN** the Host truncates the partial file and downloads it again in full

### Requirement: Atomic promotion

The downloader MUST write the incoming bundle under `<bundlePath>.partial/`,
MUST move verified files into `<bundlePath>` with a rename, and MUST move
`manifest.json` last, so that the engine never observes a directory whose
manifest and files disagree. A failure before the final rename MUST leave the
previously installed bundle intact.

#### Scenario: Crash during download

- **WHEN** the Host process exits while files are being fetched
- **THEN** the destination still holds the previously installed bundle, and the
  next run resumes from the staging directory

### Requirement: Progress and status route

`GET /api/ru-tts/bundle` MUST answer `200` with a snapshot that always contains
`state` (`idle`, `running` or `failed`) and `installed` (`present`, `valid`,
`path`, and the installed `bundleVersion` and voice ids when the manifest is
readable). While a task is live the snapshot MUST also carry `phase`
(`manifest`, `download`, `verify` or `install`), the current file index and
name, bytes done and total, and an estimated rate. The route MUST NOT start,
resume or cancel work.

#### Scenario: Idle profile without a bundle

- **WHEN** no download has run and no bundle exists
- **THEN** the snapshot reports `state: idle` and `installed.present: false`

#### Scenario: Progress while downloading

- **WHEN** a download is in its transfer phase
- **THEN** the snapshot reports the phase, the current file and increasing byte
  counts between two calls

### Requirement: Start and cancel routes

`POST /api/ru-tts/bundle` MUST start a download and answer `202` with the
started snapshot; a second start while a task is live MUST answer `409` with
code `bundle-busy`. `DELETE /api/ru-tts/bundle` MUST abort a live task and
answer `204`, and MUST answer `409` with `bundle-busy` when no task is running.
Both routes MUST require the WebServer's authentication admission, and neither
MUST block the response until the download finishes.

#### Scenario: Second start is refused

- **WHEN** a download is running and the client starts another one
- **THEN** the answer is `409` with code `bundle-busy` and the running task keeps
  its progress

#### Scenario: Cancel stops the transfer

- **WHEN** the client cancels a running download
- **THEN** the answer is `204`, the snapshot returns to `idle` and no further
  file requests are made

### Requirement: Failure codes

The downloader MUST report failures as stable codes: `bundle-source-invalid`,
`bundle-manifest-invalid`, `bundle-download-failed`, `bundle-integrity-failed`,
`bundle-disk-space` and `bundle-busy`. Every failure MUST leave the previously
installed bundle usable, and the failure MUST remain visible in the status
snapshot until the next start clears it.

#### Scenario: Not enough disk space

- **WHEN** the destination filesystem cannot hold the planned transfer
- **THEN** the start fails with `bundle-disk-space` before the first file is
  requested

#### Scenario: Network failure mid-run

- **WHEN** a file request fails after planning
- **THEN** the snapshot reports `state: failed` with `bundle-download-failed` and
  the partial file stays available for the next attempt
