## 1. Cache key and store

- [x] 1.1 Add a Host module that builds the text hash and settings fingerprint from raw request text, resolved speech settings, the dictionary and the bundle manifest identity
- [x] 1.2 Implement the profile-scoped cache directory with owner-only permissions, strict filename validation, atomic temp-plus-rename write and access-time updates
- [x] 1.3 Implement retention by 30-day access age and eviction from the 500 MiB limit to the 400 MiB target, including a timer owned by the plugin effect
- [x] 1.4 Unit-test key stability, key changes on voice/dictionary/bundle changes, filename rejection, atomic commit and both eviction triggers

## 2. Opus stream integration

- [x] 2.1 Add cache lookup to `POST /api/ru-tts/stream-opus` and serve a hit as WebM with `no-store`, without engine, ffmpeg or history writes
- [x] 2.2 Write the completed WebM to the cache after a successful miss, leaving aborted and failed streams uncached
- [x] 2.3 Join concurrent identical requests through an in-flight map with subscriber-counted cancellation
- [x] 2.4 Make the history re-synthesis route bypass lookup and invalidate the entry for its key
- [x] 2.5 Test hit, miss, concurrent join and re-synthesis behavior without spawning a real engine

## 3. Settings and controls

- [x] 3.1 Add `cacheMaxAgeDays` (30) and `cacheMaxBytes` (500 MiB) to the schema and settings form fields
- [x] 3.2 Extend the status view with cache file count and byte usage
- [x] 3.3 Add a clear-cache Web route under the existing connection trust policy and register it through `ctx.inject(['webServer'], …)`
- [x] 3.4 Render a separate Speech cache expander with the two fields, usage statistics and Clear cache action, plus locale copy
- [x] 3.5 Cover key derivation and store behavior with unit tests; cover the clear action and cache stats through the Web route in e2e tests

## 4. Verification

- [x] 4.1 Run `just lint`, `just test`, `just validate` and the Opus route e2e suite
- [x] 4.2 Check a replay in the e2e profile: first take caches, repeat hits the cache, history gains no version, Clear cache removes only cache files
- [x] 4.3 Update README and CONTEXT; propose a CHANGELOG entry for approval
