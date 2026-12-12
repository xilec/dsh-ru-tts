# audio-cache

## MODIFIED Requirements

### Requirement: Cache key derivation

The Host MUST derive one cache key per playable take from the SHA-256 of the
raw UTF-8 bytes of the request `text` and the SHA-256 of a canonical JSON
fingerprint. The fingerprint MUST include a schema version, the engine identity
(`teratts` or `gigaedge`), the effective voice, the model id, the declared
markup form and budget (`format`, `budget`), the reply clamp (`maxChars`), the
code-block mode, the table mode, the English reading mode, the parsed
pronunciation dictionary, the bundle identity read from `manifest.json`
(`model_id`, `model_version`, `upstream_revision`) and that manifest's
`sample_rate`. The
schema version MUST change when the engine identity is introduced, so takes
stored by a build without it are never reused. The filename MUST be
`<textHash>-<settingsHash>.webm` and MUST match a strict hex-and-extension
pattern. Raw text MUST NOT appear in a path or a response header.

#### Scenario: Same text and settings share one key

- **WHEN** two requests carry the same text and resolve to the same engine,
  voice, model, reading modes, dictionary and bundle
- **THEN** both requests resolve to one cache filename

#### Scenario: A speech setting or bundle changes the key

- **WHEN** the same text is requested after the voice, dictionary or manifest
  identity changes
- **THEN** the settings hash changes and the request cannot hit the old take

#### Scenario: An engine switch changes the key

- **WHEN** the same text and settings are spoken after `engine` changes from
  `gigaedge` to `teratts`
- **THEN** the settings hash changes and the GigaEdge take is not replayed

#### Scenario: A markup form or budget changes the key

- **WHEN** the same text is requested once as a reply and once as a document
  read, or after `maxChars` changes
- **THEN** the settings hash changes and neither take replays for the other

#### Scenario: The key never contains the request text

- **WHEN** a take is stored for a text with Russian words
- **THEN** the filename contains only lowercase hex digests and the `.webm`
  extension
