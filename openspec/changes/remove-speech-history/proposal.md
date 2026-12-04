# Remove speech history

## Why

Speech history was inherited from `the original cloud TTS plugin` as a user-facing archive, but
the new audio cache now serves every replay. The dock no longer reads
`/api/ru-tts/recordings`; the route still writes a multi-megabyte WAV for each
first synthesis into an uncapped directory. The stored WAV and the cached WebM
hold the same audio, and no other plugin consumes the recordings API.

## What Changes

- Remove the recordings store, its four Web routes, types and path constants.
- Remove the `save` flag from both streaming routes and from the browser API;
  synthesis no longer persists audio outside the cache.
- Remove the `settings.section` history page, its client helpers, locale copy
  and styles.
- Keep `ru-tts-say` writing its WAV into the session workspace, but stop
  archiving a second copy into speech history.
- Update specs, README, CONTEXT and the tests that asserted history entries.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `local-engine-synthesis`: remove the speech-history requirement, drop history
  sentences from the streaming route and the say tool.
- `speech-ui`: remove the speech history page requirement.

## Impact

- Deletes `src/recordings.ts`, `src/wav.ts`, `tests/recordings.test.mjs`,
  `tests/wav.test.mjs` and the browser `RecordingsPage`/`RecordingsList`
  components.
- Changes the request contract of `POST /api/ru-tts/stream` and
  `/api/ru-tts/stream-opus`: `save` is no longer accepted.
- The browser plugin keeps only the configuration card in `settings.section`.
- Existing recordings directories are left untouched on disk; this change does
  not delete user data.
- No change to the audio cache, the dock, the model bundle or the service
  protocol.

## Non-goals

- No migration or automatic deletion of existing `ru-tts-recordings`
  directories.
- No replacement text-only history: the chat transcript already holds the
  answers and the dock replays them from the cache.
- No change to the workspace file produced by `ru-tts-say`.
