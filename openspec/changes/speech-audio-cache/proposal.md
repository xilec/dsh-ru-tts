# Speech audio cache

## Why

Every read-aloud re-runs the local engine and, with the default `save`, appends
another WAV version to speech history. Returning to an answer already spoken
therefore pays full synthesis again and grows history by another multi-megabyte
file. One observed profile held 27 distinct texts as 50 WAV versions
(~578 MiB), most of them repeats. The browser session store keeps six players
in memory, but that cache disappears on reload and does not survive a new
session.

## What Changes

- Add a profile-scoped disk cache for complete Opus/WebM takes produced by
  `POST /api/ru-tts/stream-opus`. A hit serves the stored bytes without running
  the engine or ffmpeg.
- Derive the cache key from the SHA-256 of the raw request text plus a SHA-256
  fingerprint of the settings that affect speech: effective voice, model,
  reading modes, pronunciation dictionary, bundle identity and sample rate.
- Deduplicate identical synthesis requests that are in flight in the same Host
  process, with cancellation tied to the last subscriber rather than to one
  client disconnect.
- Keep history and cache separate. A cache hit adds no recording version;
  explicit re-synthesis bypasses the lookup and invalidates the cached take.
- Retain cached takes for 30 days since last access and evict by least recent
  access when the store exceeds 500 MiB, removing enough files to fall back to
  400 MiB.
- Add a separate "Speech cache" block to the configuration card with the age
  and size settings, cache usage statistics and a Clear cache action.

## Capabilities

### New Capabilities

- `audio-cache`: cache key derivation, cached playback, in-flight deduplication,
  atomic writes, retention, eviction and operator controls for synthesized speech.

### Modified Capabilities

None. The existing synthesis, streaming and configuration-card requirements
remain in force; the new capability adds requirements alongside them.

## Impact

- New Host module for the key, the file store, in-flight joins and retention;
  the Opus stream route gains a lookup and a write path.
- New settings fields, status statistics and two Web routes for cache
  statistics and clearing; routes registered on the `webServer` service.
- New expander, locale copy and tests in the configuration card.
- Cache directory is profile-scoped, like speech history; existing recordings
  and their index are untouched.
- No protocol or Rust service changes, no new runtime dependency.

## Non-goals

- No segmentation of a long answer into cached pieces: one synthesis remains
  one WebM take.
- No caching of `POST /synthesize`, `/stream` or the history routes; the audition
  and the `ru-tts-say` tool keep synthesizing directly.
- No Markdown, Unicode or whitespace normalization of the cache key text. Two
  differently formatted texts that sound the same may occupy separate entries.
- No change to how recording versions are written or deleted.
