## Context

`POST /api/ru-tts/stream-opus` currently synthesizes the whole text through one
sidecar call, pipes PCM into ffmpeg and forwards the growing WebM body to the
browser. The browser keeps a few players in memory, but a reload or a new
session loses them: playing the same answer again always runs the engine. The
Host already resolves profile-scoped directories in `profile-dir.ts` and
serves every route behind the WebServer connection trust fence. No audio store
exists on the Host today.

## Goals / Non-Goals

**Goals:**

- Serve an already spoken take from disk without synthesis or encoding.
- Run one synthesis per identical in-flight request and share its result.
- Bound the store by age and size without operator attention; expose usage and
  a clear action.
- Keep audio reusable only while every setting that changes its sound is the
  same.

**Non-goals:**

- Caching the WAV route, the PCM route or the agent tool.
- Segment-level caching, indexing by message id, or sharing a store between
  profiles.
- Normalizing the request text before hashing.
- Changing the service protocol or adding a runtime dependency.

## Decisions

1. **Cache the encoded take only.** The dock replays through `/stream-opus`, so
   the WebM body is the unit of reuse. Rejected: caching the WAV route too — it
   would duplicate bytes and add a second hit path with no replay consumer.

2. **Key = text hash + canonical settings hash.** `sha256` of the raw UTF-8
   request text and `sha256` of a fixed-order JSON document form
   `<textHash>-<settingsHash>.webm`. The document carries a schema version, the
   effective voice, model id, code/table/English modes, the parsed dictionary,
   the manifest identity (`model_id`, `model_version`, `upstream_revision`) and
   its `sample_rate`. Rejected: hashing normalized text (extra runtime work and
   two spellings could still sound different) and hashing a message id (the
   route never receives one).

3. **One profile-scoped store with strict names.** The directory comes from
   `profileScopedDefault('ru-tts-audio-cache')`, falling back to the DSH home
   when no profile is active. It is created lazily at mode 0700, files at 0600.
   Reads, deletes and cleanup only accept `^[0-9a-f]{64}-[0-9a-f]{64}\.webm$`.
   Rejected: a shared global store (bleeds audio between profiles) and using
   the request text as a filename (leaks message content into paths).

4. **Atomic commit after success.** A take is written to a random sibling with
   `wx`, closed, then renamed over the final name. Bytes are the exact WebM
   sent to the browser; failures and aborts remove the temporary sibling and
   never create a visible entry. Rejected: storing PCM and re-encoding on a hit
   (another ffmpeg pass, possibly different bytes).

5. **Lookup before the engine.** The route derives the key and reads the store
   before describing the service. A hit sends the file with the same content
   type, `x-sample-rate` from the manifest and `cache-control: no-store`, then
   bumps atime explicitly (`noatime` mounts must not pin entries). Rejected:
   describing the service on a hit (a sidecar round trip that defeats the
   point of the cache).

6. **Join by key with subscriber counting.** One map entry per key holds an
   `AbortController` and a promise. A second caller increments the subscriber
   count and awaits the same promise. A response closing early releases its
   subscription; the shared controller aborts only at zero subscribers. A
   rejected promise removes the entry so the next request starts fresh. A
   caller arriving after the take is complete receives the full buffered take.
   Rejected: tying cancellation to the first request's socket (one closed tab
   would kill another's playback) and a global synthesis lock (would serialize
   unrelated texts).

7. **Retention on a timer and before writes.** Cleanup removes entries whose
   atime is older than the configured age (default 30 days), then evicts least
   recently accessed entries until usage is at most 80% of the byte budget
   (default 500 MiB). A plugin effect owns the hourly timer. Rejected: mtime
   expiry (would delete frequently replayed takes) and manual-only cleanup
   (unbounded growth).

8. **Settings and controls through existing seams.** Two volatile numeric
   fields (`cacheMaxAgeDays`, `cacheMaxBytes` in bytes) join the schema and the
   settings form; the status view gains `{files, bytes}`; a POST route clears
   cache files only. Both new routes register through
   `ctx.inject(['webServer'], …)` like the existing ones and mark answers
   `no-store`. Rejected: patch-only configuration (no way to reclaim space)
   and a separate trust fence (inconsistent admission).

## Risks / Trade-offs

- An incomplete fingerprint serves stale audio → schema version plus every
  field passed to synthesis; add a field whenever a synthesis setting appears.
- A reader could see a partial file → temp sibling plus rename, strict filename
  gate, and writes only after the encoder exits successfully.
- One closing tab could cancel shared work → subscriber-counted release; a
  finished take stays available to late subscribers.
- A hash is guessable for short texts → hashes only in paths, 0700/0600 modes,
  profile-scoped directory.
- The manifest may be absent → the route skips lookup and write, preserving
  the existing synthesis path unchanged.
- `x-sample-rate` on a hit comes from the manifest rather than a fresh
  `describe` call; keeping the hit sidecar-free is the higher priority.

## Migration Plan

The directory is created on the first successful cached synthesis. Existing
bundles and profiles need no migration; removing the plugin leaves an inert
directory the operator may delete.

## Open Questions

- Whether other synthesis routes will need a replay cache later; this change
  keeps them on the direct path.
