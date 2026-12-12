# audio-cache Specification

## Purpose
How the Host reuses synthesized speech: a profile-scoped WebM cache keyed by
raw text and a canonical settings fingerprint, sidecar-free replay of stored
takes, one shared synthesis per in-flight key, atomic storage with age and
size retention, and operator controls for usage and clearing.
## Requirements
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

### Requirement: Cached Opus playback

`POST /api/ru-tts/stream-opus` MUST look up the key before starting a synthesis.
On a hit the Host MUST stream the stored bytes with `content-type:
audio/webm; codecs=opus`, the same `x-sample-rate` and `cache-control: no-store`
as a fresh take; it MUST NOT call the sidecar, start ffmpeg or write another
audio file. On a miss the existing synthesis and progressive streaming MUST run
unchanged, and the complete WebM take MUST be stored only after the encoder
exits successfully.

#### Scenario: Replaying an answer uses the stored bytes

- **WHEN** a cached take exists for the request text and settings
- **THEN** the response carries those bytes and the sidecar receives no request

#### Scenario: A miss stores the completed take

- **WHEN** synthesis and encoding finish successfully for a new key
- **THEN** the WebM body is stored under that key and a later request hits it

#### Scenario: A failed or abandoned take is not stored

- **WHEN** the encoder exits non-zero or the last subscriber leaves mid-synthesis
- **THEN** no cache file is committed for that key

### Requirement: In-flight deduplication

The Host MUST keep one synthesis in flight per cache key in the Host process. A
request arriving while that key is being synthesized MUST await the same result
instead of starting a second synthesis. The shared synthesis MUST NOT be
cancelled when one subscriber disconnects; it MUST be cancelled only when the
last subscriber leaves. A failed shared synthesis MUST be removed from the
in-flight table so the next request starts a fresh one.

#### Scenario: Concurrent identical requests synthesize once

- **WHEN** two requests with the same key arrive before the first synthesis ends
- **THEN** the sidecar receives one synthesis and both responses carry the complete take

#### Scenario: One disconnect keeps the other subscriber alive

- **WHEN** one of two subscribers disconnects while the shared synthesis runs
- **THEN** the synthesis continues and the remaining subscriber receives the audio

#### Scenario: Failure clears the in-flight entry

- **WHEN** a shared synthesis fails
- **THEN** the entry is removed and a later request can start a new synthesis

#### Scenario: A late subscriber receives the finished take

- **WHEN** a subscriber joins after the shared synthesis resolved but before the entry is released
- **THEN** it receives the complete WebM take from that synthesis

### Requirement: Atomic cache storage

The Host MUST write each new file to a temporary sibling in the same directory
and rename it only after the stream finishes successfully. The cache directory
MUST be scoped to the active DSH profile, or to the DSH home when no profile is
active, and MUST use mode 0700; cache files MUST use mode 0600. Every read and
delete MUST validate the filename pattern before touching the file. A failed
write MUST leave no visible cache entry.

#### Scenario: A partial file is never served

- **WHEN** encoding fails after the temporary file received bytes
- **THEN** no file with the cache filename exists and a later request misses

#### Scenario: A malformed filename is rejected

- **WHEN** a cache lookup or clear action encounters a filename outside the pattern
- **THEN** the Host ignores it and does not serve or report it as cached audio

### Requirement: Cache retention and eviction

The Host MUST remove cache entries whose last access is older than the
configured age, default 30 days. It MUST cap total cache size at the configured
limit, default 500 MiB, and when the limit is exceeded MUST evict least recently
accessed entries until usage falls to at most 80% of the limit. Each hit MUST
update the entry's access time explicitly. Cleanup MUST run before a new write
and on a timer owned by the plugin's effect.

#### Scenario: A repeated take stays within the age limit

- **WHEN** a take is replayed before its 30-day access age expires
- **THEN** its access time advances and it is not removed as old

#### Scenario: Size eviction stops at the target

- **WHEN** a successful synthesis brings cache usage above the byte budget
- **THEN** the least recently accessed takes are removed until usage is at most 80% of the budget

### Requirement: Cache settings and controls

The configuration card MUST render a separate Speech cache block with an age
field in days, a size field in MiB, the current cache usage and a Clear cache
action. The defaults MUST be 30 days and 500 MiB. The fields MUST be saved
through the `ru-tts` settings namespace as `cacheMaxAgeDays` and
`cacheMaxBytes` in bytes. The status view MUST expose cache `{files, bytes}`.
The clear action MUST call a Web route that deletes cache files only, follows
the existing connection trust policy and marks its answer `cache-control:
no-store`; afterwards the usage display MUST show zero.

#### Scenario: Defaults are shown and saved

- **WHEN** the card renders with no saved cache settings
- **THEN** it shows 30 days and 500 MiB, and editing either field persists it on Save

#### Scenario: Clear cache reports the new usage

- **WHEN** the operator activates Clear cache and the route finishes
- **THEN** cache usage drops to zero and the installed bundle is unchanged

#### Scenario: Clear leaves every other file alone

- **WHEN** the clear route runs in a directory that also holds unrelated files
- **THEN** only files matching the cache filename pattern are removed

