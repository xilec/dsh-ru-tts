## Context

`POST /api/ru-tts/stream-opus` synthesizes the whole text through one sidecar
call, encodes PCM to Opus/WebM with ffmpeg, streams the growing file to the
browser and, unless `save` is false, appends the assembled WAV to speech
history. The browser session store keeps six media players in memory, so
replaying an answer during one session avoids re-synthesis, but reloading,
leaving the session or returning later always runs the engine again. Speech
history already stores the bytes on disk; it is an append-only user record and
is not a lookup cache.

The installed harness provides `dsh-atomic-write` (`writeFileAtomic`,
`withFileLock`) and `dsh-home-paths` with a `cache` category for regenerable
content. This plugin already resolves profile-scoped data directories in
`profile-dir.ts`. Similar third-party DSH plugins use a SHA-256 content
address, temp-plus-rename writes, a byte or file budget and a shared in-flight
synthesis; Home Assistant uses one cache object per key with consumer queues.

## Goals / Non-Goals

**Goals:**

- Return an already spoken answer from disk without synthesis, ffmpeg or a new
  history version.
- Prevent two concurrent identical requests from running the engine twice.
- Bound cache size and age without operator attention, and give the operator
  an explicit clear action.
- Keep stale audio out of the cache when voice, reading settings, dictionary
  or model bundle changes.

**Non-goals:**

- Segment-level caching, transcript-level indexing, or cache sharing between
  profiles.
- Normalizing the text before hashing, or hashing message ids the Web route
  does not receive.
- Changing speech history, the WAV synthesize route or the PCM stream route.

## Decisions

1. **Cache only the Opus/WebM take.** The dock replays through `/stream-opus`,
   so one cached file is the unit of reuse. Rejected: caching the WAV
   `/synthesize` route too, which would duplicate bytes and add a second hit
   path without a replay consumer.

2. **Key from raw text plus a settings fingerprint.** `sha256` of the UTF-8
   bytes of `request.text` and `sha256` of a canonical JSON fingerprint form
   the filename `<textHash>-<settingsHash>.webm`. The fingerprint contains the
   effective voice, model id, code-block and table modes, English reading mode,
   the parsed pronunciation dictionary and the bundle identity read from
   `manifest.json` (`model_id`, `model_version`, `upstream_revision`,
   `sample_rate`), plus a schema version. The fingerprint is computed once per
   configuration snapshot. Rejected: `toSpeakableText` plus Unicode
   normalization before hashing, which adds runtime work for a rare case; raw
   text alone, which would serve old audio after a voice or dictionary change;
   message id, which the Web route does not receive.

3. **Store bytes as produced.** The cache file receives the exact WebM stream
   sent to the browser, written to a temporary sibling and renamed only after
   the encoder exits successfully and the response completes. A failed or
   aborted synthesis writes nothing. A strict filename regex gates reads and
   deletes; directories are 0700 and files 0600. Rejected: storing PCM or WAV
   and re-encoding on a hit, which adds an ffmpeg pass and can change bytes.

4. **Join identical in-flight requests.** One `Map` entry per combined key
   holds the shared synthesis promise. Late callers await the same result; the
   first caller's abort signal is not the shared signal. A subscriber count
   aborts the shared synthesis only when the last subscriber leaves. A failed
   entry is removed so the next request starts fresh. Rejected: one synthesis
   per request, which doubles CPU on double clicks and parallel tabs; a global
   synthesis lock, which serializes unrelated texts.

5. **Hit behavior.** A hit writes the same content type and `cache-control:
   no-store`, streams the whole file and touches its access time. No sidecar
   call, no encoder process and no recording version. Rejected: appending a
   history version on a hit, which would keep growing history for a replay.

6. **Retention by access time.** The age limit is 30 days since last access;
   the size limit is 500 MiB. Exceeding it removes least recently accessed
   entries until usage falls to 400 MiB. Cleanup runs before a new write and on
   a timer owned by the plugin effect. Access time is updated explicitly with
   `utime` so `noatime` mounts do not pin entries to their creation time.
   Rejected: mtime-based expiry, which deletes frequently repeated takes;
   manual-only cleanup, which lets the directory grow without bound.

7. **Operator controls.** Two settings fields, usage statistics and a Clear
   cache action live in a separate Speech cache expander on the configuration
   card. Statistics come from the status view; clearing is a POST route that
   deletes cache files only. New routes follow the existing connection trust
   fence and are registered through `ctx.inject(['webServer'], …)` so they
   survive the one-time webServer replacement at boot. Rejected: patch-only
   configuration, which gives the operator no way to reclaim disk space.

8. **Re-synthesis bypasses the cache.** The history re-synthesis route always
   calls the engine with the current settings, so a deliberate new
   take becomes the one replayed afterwards; the previous cached entry is
   invalidated so the next replay synthesizes fresh audio.
## Risks / Trade-offs

- An incomplete settings fingerprint serves stale audio → include a schema
  version and every field passed to `synthesizeSpeechStream`; add a field when
  a new synthesis setting appears.
- A reader could see a partially written file → write to a random temp sibling
  and rename only on success; validate the filename before serving.
- Shared synthesis could be cancelled by one closing tab → track subscribers
  and abort only when the last one leaves.
- Cache and history hold separate copies of the same audio → keep the stores
  separate and make only the cache evictable; history versions stay intact.
- Different formatting of the same text produces a cache miss → accepted for
  the rare case; normalization was rejected as unnecessary runtime work.
- A hash of short text is guessable from a word list → only hashes appear in
  filenames; the store stays under the profile with 0700/0600 permissions.

## Migration Plan

The cache directory is created lazily on the first successful synthesis.
Speech history, its index and installed recordings are untouched. Existing
profiles start with an empty cache. Disabling or removing the plugin leaves an
inert directory that the operator may delete; no data migration is needed.

## Open Questions

- Whether to cache the WAV `/synthesize` route later if a consumer with repeat
  playback appears. The current change keeps that route unchanged.
