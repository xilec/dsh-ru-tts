## Why

Every replay of an already spoken answer currently runs the local engine and ffmpeg again, even though the same Opus/WebM take was produced moments ago. Returning to an earlier message therefore pays full synthesis each time and keeps no reusable copy between sessions.

## What Changes

- Add a profile-scoped disk cache for complete Opus/WebM takes produced by `POST /api/ru-tts/stream-opus`. A hit streams the stored bytes without starting the sidecar or an encoder.
- Derive one key per take from the SHA-256 of the raw UTF-8 request text and a SHA-256 fingerprint of the settings that affect speech: effective voice, model id, code/table/English modes, parsed pronunciation dictionary, bundle identity read from `manifest.json` and sample rate.
- Join identical synthesis requests that are in flight in the same Host process: one synthesis per key, cancellation only when the last subscriber leaves, and a full finished take for late subscribers.
- Bound the store by access age (30 days) and size (500 MiB), evicting least recently accessed takes to 80% of the budget.
- Add `cacheMaxAgeDays` and `cacheMaxBytes` settings, cache usage in the status view, a clear-cache Web route, and a separate "Speech cache" block on the configuration card.

## Capabilities

### New Capabilities

- `audio-cache`: key derivation, cached playback, in-flight deduplication, atomic storage, retention, eviction and operator controls for synthesized speech.

### Modified Capabilities

- `speech-ui`: the configuration card gains a Speech cache block with two settings fields, a usage display and a Clear cache action.

## Impact

- New Host modules for the key/fingerprint, the disk store and the in-flight joins; the Opus stream route gains a lookup, a write and a shared-synthesis path.
- One status field, one clear-cache Web route, two settings fields, browser API/card/locales/styles and the generated `lib/` bundle.
- No protocol or Rust service changes, no new runtime dependency and no new directory outside the active DSH profile.

## Non-goals

- No caching of the WAV route, the PCM route or the agent tool; those keep synthesizing directly.
- No segment-level caching: one synthesis remains one WebM take.
- No normalization of the request text before hashing: two differently formatted texts that sound the same may occupy separate entries.
- No user-visible record of what was cached: the store holds derived bytes only, and clearing it never touches data outside the cache directory.
