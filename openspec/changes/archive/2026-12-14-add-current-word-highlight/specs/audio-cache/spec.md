## MODIFIED Requirements

### Requirement: Cache key derivation

The Host MUST derive one cache key per playable take from the SHA-256 of the
raw UTF-8 bytes of the request `text` and the SHA-256 of a canonical JSON
fingerprint. The fingerprint MUST include a schema version, the engine identity
(`teratts` or `gigaedge`), the effective voice, the model id, the code-block
mode, the table mode, the English reading mode, the parsed pronunciation
dictionary, the bundle identity read from `manifest.json` (`model_id`,
`model_version`, `upstream_revision`) and that manifest's `sample_rate`. The
schema version MUST change when the engine identity is introduced, so takes
stored by a build without it are never reused, and MUST change when a take
gains new derived data — the timings of the current schema version — so a take
without them is not served to a build that expects them. The filename MUST be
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

#### Scenario: The key never contains the request text

- **WHEN** a take is stored for a text with Russian words
- **THEN** the filename contains only lowercase hex digests and the `.webm`
  extension

#### Scenario: A take stored without timings is not reused

- **WHEN** a cache directory holds a take stored under the previous schema
  version
- **THEN** the request misses, synthesizes again and stores the take with its
  timings under the new schema version

## ADDED Requirements

### Requirement: Word timings beside the cached take

The Host MUST store a cached take's word timings in a sibling
`<textHash>-<settingsHash>.words.json` next to the `.webm`, written with the
same temporary-file-and-rename rule after the audio file is committed. The
payload MUST carry the exact request text the sidecar synthesized and the
timings list of the `done` frame, so a reader can slice the spoken tokens
without re-normalizing anything. A take without timings MUST be stored without
a sidecar file, and a replay MUST then behave as a take whose timings are
missing.

Retention, usage and clearing MUST treat the pair as one entry: a take's
`files` count is its audio file, its `bytes` count both files, evicting or
clearing the take MUST delete both, and a `.words.json` without its audio file
MUST be deleted instead of being reported as cached audio. Every sidecar read,
write and delete MUST validate the filename against the strict pattern before
touching the file.

#### Scenario: A cached take replays with its timings

- **WHEN** a new take completes with timings
- **THEN** the `.webm` and the `.words.json` are both present and a later
  lookup returns the same text and timings without calling the sidecar

#### Scenario: A take without timings stores no sidecar

- **WHEN** a synthesis completes without word timings
- **THEN** only the `.webm` is written and a timings lookup answers that none
  exist

#### Scenario: Eviction removes both files

- **WHEN** retention evicts a take that has timings
- **THEN** its audio and its `.words.json` are gone and the usage count drops
  by one take

#### Scenario: An orphaned sidecar is not cached audio

- **WHEN** cleanup finds a `.words.json` whose `.webm` is absent
- **THEN** it deletes the sidecar and does not report the take as cached

#### Scenario: Clear removes sidecars

- **WHEN** the operator clears the cache
- **THEN** every `.webm` and every `.words.json` of the cache is deleted and
  unrelated files stay

#### Scenario: A malformed sidecar name is ignored

- **WHEN** a read, write or delete is attempted with a name outside the cache
  pattern
- **THEN** the Host refuses it without touching the file

### Requirement: Cache retention and eviction

The Host MUST remove cache entries whose last access is older than the
configured age, default 30 days. It MUST cap total cache size at the configured
limit, default 500 MiB, and when the limit is exceeded MUST evict least recently
accessed entries until usage falls to at most 80% of the limit. A take's age
and size MUST consider its timings sidecar with its audio file, and the total
size MUST include sidecar bytes. Each hit MUST update the entry's access time
explicitly. Cleanup MUST run before a new write and on a timer owned by the
plugin's effect; it MUST also remove orphaned sidecars.

#### Scenario: A repeated take stays within the age limit

- **WHEN** a take is replayed before its 30-day access age expires
- **THEN** its access time advances and it is not removed as old

#### Scenario: Size eviction stops at the target

- **WHEN** a successful synthesis brings cache usage above the byte budget
- **THEN** the least recently accessed takes are removed until usage is at most 80% of the budget

#### Scenario: Sidecar bytes count towards the budget

- **WHEN** timings push a take's total size over the byte budget
- **THEN** eviction counts those bytes and removes whole takes, never a lone
  audio file
