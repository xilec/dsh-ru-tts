## Context

`the original cloud TTS plugin` shipped a "speech history" page: every read-aloud was archived as
a WAV, grouped by text, with versions for side-by-side comparison. The fork
kept that design. The `speech-audio-cache` change added a profile-scoped WebM
cache keyed by raw text plus a settings fingerprint, so replay no longer reads
the recordings store. The host still writes a WAV to history when `save` is
true, which is the default of `openOpusSpeech`. A local profile accumulated 50
WAV versions (~578 MiB), most of them repeats from before the cache. Grep of
the repository found no consumer outside the plugin's own history page and the
say tool.

## Goals / Non-Goals

**Goals:**

- Remove the duplicate durable store and the routes that maintain it.
- Leave one durable replay path: the bounded, evictable audio cache.
- Keep the agent tool's workspace file, which channel send tools require.

**Non-goals:**

- Deleting recordings already on disk.
- Adding a lightweight log of spoken texts; the session transcript is that log.
- Changing synthesis, normalization or the service protocol.

## Decisions

1. **Delete the store instead of keeping metadata.** The user asked for full
   removal. A text-only log would still need a re-synthesis path and would not
   preserve the exact old audio, so it would keep most of the complexity.
   Rejected: keeping `index.json` with cache keys, because the key is a one-way
   hash and cannot reproduce the text or the voice of an old take.

2. **Drop `save` from both stream routes.** With no history to write, the flag
   has no meaning. The client sends it today only because the API defaults to
   `true`; removing it on both sides keeps the wire contract honest. Rejected:
   accepting and ignoring `save`, which would leave a dead field in the spec
   and in tests.

3. **Keep the say tool's workspace WAV.** The upstream README documents that
   channel voice-send tools accept paths only from the session workspace, not
   from the recordings directory. Only the second archive copy is removed.
   Rejected: removing the workspace file, which would break the tool's purpose.

4. **Unregister the history page.** The browser plugin keeps its configuration
   card in `settings.section`; `RecordingsPage`, `RecordingsList`, their API
   helpers, locale keys and styles are deleted. Rejected: keeping an empty
   page with an explanatory note, which adds a slot with no function.

5. **Leave old directories alone.** The plugin stops reading and writing
   `ru-tts-recordings`; operators can delete it themselves. Rejected: deleting
   user files on plugin upgrade, which would destroy data without consent.

## Risks / Trade-offs

- An external client could still call `/recordings` → breaking change; no
  documented consumer exists, and the CHANGELOG entry will name the removed
  routes.
- Users lose stored takes and version comparison → accepted; the cache replays
  current-settings audio and the transcript keeps the text.
- Existing directories consume disk until manually removed → documented in
  README and CONTEXT.
- `save: false` request bodies become unknown fields → the routes ignore
  unknown JSON fields as before, so old clients still get audio without history.

## Migration Plan

Build and install the plugin as usual. No data migration: the plugin stops
touching the old directory. Operators who want the space back delete
`<DSH_HOME>/profiles/<profile>/ru-tts-recordings/` manually after upgrading.
No rollback hook is needed beyond reinstalling the previous plugin version.

## Open Questions

None.
