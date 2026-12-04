## ADDED Requirements

### Requirement: Cache key derivation

The Host MUST derive one cache key per playable take from the SHA-256 of the
raw UTF-8 bytes of the request `text` and a SHA-256 fingerprint of the settings
that affect synthesis. The fingerprint MUST include the effective voice, the
model id, the code-block mode, the table mode, the English reading mode, the
parsed pronunciation dictionary, the bundle identity from its manifest and a
schema version. The cache filename MUST be `<textHash>-<settingsHash>.webm` and
MUST match a strict hex-and-extension pattern. The Host MUST NOT write the raw
text into the cache path or into any response header.

#### Scenario: Same text and settings share one key

- **WHEN** two requests carry the same text and resolve to the same voice,
  model, reading settings, dictionary and bundle
- **THEN** both requests resolve to one cache filename

#### Scenario: A changed voice changes the key

- **WHEN** the same text is requested after the effective voice changes
- **THEN** the settings hash changes and the request cannot hit the old take

#### Scenario: A changed bundle changes the key

- **WHEN** the same text is requested after the manifest identity changes
- **THEN** the settings hash changes and the request cannot hit the old take

### Requirement: Cached Opus playback

`POST /api/ru-tts/stream-opus` MUST look up the cache key before starting a
synthesis. On a hit the Host MUST stream the stored WebM bytes with the same
content type and `cache-control: no-store` as a fresh take. A hit MUST NOT
call the sidecar, start ffmpeg, or add a version to speech history. On a miss
the existing synthesis path MUST run unchanged and the completed take MUST be
written to the cache.

#### Scenario: Replaying an answer uses the cache

- **WHEN** the route receives a text and settings whose cached WebM exists
- **THEN** the response carries those bytes and the engine receives no request

#### Scenario: A hit leaves history unchanged

- **WHEN** a cached take is served with the default save setting
- **THEN** the recordings index gains no new version

#### Scenario: A miss caches the completed take

- **WHEN** synthesis and encoding finish successfully for a new key
- **THEN** the resulting WebM is stored under that key and a later request hits it

#### Scenario: A failed take is not cached

- **WHEN** the client disconnects or the encoder exits non-zero mid-synthesis
- **THEN** no cache file is committed for that key

### Requirement: In-flight deduplication

The Host MUST keep one synthesis in flight per cache key in the Host process.
A request arriving while that key is being synthesized MUST await the same
result instead of starting a second synthesis. The shared synthesis MUST NOT be
cancelled when one subscriber disconnects; it MUST be cancelled only when the
last subscriber leaves. A failed shared synthesis MUST be removed from the
in-flight table so the next request starts a fresh one.

#### Scenario: Concurrent identical requests synthesize once

- **WHEN** two requests with the same key arrive before the first synthesis ends
- **THEN** the sidecar receives one synthesis and both responses carry that audio

#### Scenario: One disconnect keeps the other subscriber alive

- **WHEN** one of two subscribers disconnects while the shared synthesis runs
- **THEN** the synthesis continues and the remaining subscriber receives the audio

#### Scenario: Failure clears the in-flight entry

- **WHEN** a shared synthesis fails
- **THEN** the entry is removed and a later request can start a new synthesis

### Requirement: Atomic cache storage

The Host MUST write a new cache file to a temporary sibling in the same
directory and rename it only after the stream completes successfully. The cache
directory MUST be scoped to the active DSH profile, or to the legacy home when
no profile is active, and MUST use owner-only permissions. Every read and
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
limit, default 500 MiB, and on exceeding it MUST evict least recently accessed
entries until usage falls to 80% of the limit. Each hit MUST update the entry's
access time explicitly. Cleanup MUST run before a new write and on a timer
owned by the plugin's effect.

#### Scenario: A repeated take stays within the age limit

- **WHEN** a take is replayed within 30 days of its last access
- **THEN** its access time advances and it is not removed as old

#### Scenario: Size eviction stops at the target

- **WHEN** a successful synthesis brings cache usage above 500 MiB
- **THEN** the Host evicts least recently accessed entries until usage is at most 400 MiB

#### Scenario: Clearing leaves history intact

- **WHEN** the operator clears the cache
- **THEN** every cache file is removed and the recordings index and WAV files remain

### Requirement: Cache settings and controls

The configuration card MUST render a separate Speech cache block with an age
field in days, a size field in MiB, the current cache usage and a Clear cache
action. The defaults MUST be 30 days and 500 MiB. The age and size fields MUST
be saved through the settings namespace. The clear action MUST call a Host
route that deletes cache files only and then refresh the usage display. Cache
statistics and clear MUST be exposed through Web routes that follow the
existing connection trust policy and mark responses `cache-control: no-store`.

#### Scenario: Defaults are shown and saved

- **WHEN** the card renders with no saved cache settings
- **THEN** it shows 30 days and 500 MiB, and editing either field persists it on Save

#### Scenario: Clear cache reports the new usage

- **WHEN** the operator activates Clear cache and the route finishes
- **THEN** cache usage drops to zero and speech history is unchanged

### Requirement: Re-synthesis invalidates the cached take
The speech history re-synthesis route MUST call the engine even when a cache
entry exists for its key, and MUST remove that entry so a later replay
re-synthesizes with the current settings. A cache hit MUST never stand in for
an explicit re-synthesis.

#### Scenario: Re-synthesis ignores a hit

- **WHEN** the operator re-synthesizes a recording whose key is cached
- **THEN** the sidecar runs again, a new history version is appended and the
  cached take is removed
