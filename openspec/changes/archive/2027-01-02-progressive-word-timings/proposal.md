## Why

The current-word highlight stays on the first word for several seconds on a
long answer. The Host synthesizes a whole reply as one sidecar request and the
timings side channel waits for the complete synthesis before answering, so no
word timing is available until the last chunk finishes: on a 106-second take
the first sound arrives in under a second while the timings arrive after about
6.9 seconds. The engine reports words only in its terminal `done` frame, so the
Host must split the request earlier and publish the words of finished chunks
as they arrive.

## What Changes

- Split streamed speech progressively: the first sidecar request uses a short
  warm-up budget (at most 120 characters, or `maxChars` when smaller) and the
  remaining chunks respect `maxChars`, so the words of the opening chunks are
  ready within about a second. The concatenated chunks still equal the exact
  speakable text and keep the sentence/line/word boundary preferences.
- Report cumulative word timings after each synthesized chunk with
  `complete: false` and final timings with `complete: true`, shifted onto the
  whole take clock.
- Publish that progress through the in-flight take table to the timings route,
  replaying the latest update to a subscriber that joins late.
- Change `POST /api/ru-tts/word-timings` to answer newline-delimited JSON: a
  partial line (`complete: false`) as soon as words exist, a final line
  (`complete: true`) on completion or cache hit, `204` when no word exists,
  and an incomplete stream when the synthesis fails after a partial line.
- Read the NDJSON stream incrementally in the browser and update the active
  take's highlight on every update.
- Hold the last known word while the timings list is incomplete and the
  position is past it, instead of jumping back to the first word; restore the
  existing past-the-last-word rule once timings complete.

## Capabilities

### New Capabilities
- None

### Modified Capabilities
- `local-engine-synthesis`: progressive streaming chunks and the NDJSON word
  timings side channel with in-flight progress.
- `word-highlight`: incremental timings updates and holding the last known
  word while the list is incomplete.

## Non-goals

- Changing the RuVox engine crates, the sidecar protocol or the sidecar's
  `done`-only word reporting; the engine revision stays as pinned.
- Changing the PCM route's audio format, the one-shot WAV route or the encoded
  route's audio format.
- Bumping the audio cache schema or invalidating stored takes; existing
  `.webm`/`.words.json` pairs remain valid and are still served whole.
- Changing highlight styling, the alignment algorithm, the first-word fallback
  for complete timings, or adding automatic scrolling.
- Adding settings, a new route, or per-chunk requests from the browser.

## Impact

- `src/speech-chunks.ts`: optional first-chunk budget for progressive splits.
- `src/tts.ts`: per-chunk cumulative timings progress on the streamed path.
- `src/word-timings.ts`: optional `complete` flag on `TakeTimings`.
- `src/inflight-takes.ts`: progress publication and listener replay.
- `src/opus-route.ts`: forward partial timings and publish the final update
  after the encoder and store finish.
- `src/word-timings-route.ts`: stream NDJSON updates, cache hit and failure
  paths.
- `src/client/api.ts`, `src/client/speech-player.ts`,
  `src/client/speech-session.ts`: incremental timings updates.
- `src/client/word-highlight.ts`: hold the last known word on incomplete
  timings.
- Tests for chunking, streamed progress, in-flight progress, the timings route,
  timings parsing, the client API, the player, the session store and the
  highlight controller.
- `openspec/specs/local-engine-synthesis/spec.md`,
  `openspec/specs/word-highlight/spec.md`: synced by archiving the change.
