## 1. Cache key and disk store

- [x] 1.1 Add a Host module that derives the canonical text/settings key and reads bundle identity from `manifest.json`
- [x] 1.2 Implement the profile-scoped store with 0700/0600 modes, strict filename validation, atomic temp-plus-rename writes and atime bumps on hits
- [x] 1.3 Implement access-age expiry, byte-budget eviction to 80%, cleanup before writes and a timer owned by the plugin effect
- [x] 1.4 Unit-test key stability and sensitivity, filename rejection, atomic commit, permissions, retention and clearing

## 2. Opus route and in-flight joins

- [x] 2.1 Look up the key in `POST /api/ru-tts/stream-opus` before the engine and serve a hit with the fresh response headers
- [x] 2.2 Store the complete WebM after a successful miss, best-effort, and store nothing on failure or last-subscriber cancellation
- [x] 2.3 Add a subscriber-counted in-flight map keyed by the cache filename, with failure removal and full results for late subscribers
- [x] 2.4 Unit-test hit, miss, join, cancellation and failure paths with injected doubles

## 3. Settings, status and controls

- [x] 3.1 Add `cacheMaxAgeDays` and `cacheMaxBytes` to the schema, settings snapshot and defaults
- [x] 3.2 Extend the status view with cache `{files, bytes}` and add the clear-cache Web route behind the existing trust fence
- [x] 3.3 Add browser API call, form fields, status projection and a separate Speech cache block with English locale copy and styles
- [x] 3.4 Rebuild `lib/` and commit the generated bundle with the source

## 4. Verification

- [x] 4.1 Add an e2e suite with a stub sidecar and ffmpeg for hit, concurrent join, clear and no stray audio directories
- [x] 4.2 Run `just lint`, `just test`, `just validate`, all e2e suites and the generated-bundle diff check
- [x] 4.3 Update README and CONTEXT for the new capability and archive the change into main specs
