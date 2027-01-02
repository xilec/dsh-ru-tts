## Context

Streamed synthesis already splits a document into `chunkSpeech` requests
because the sidecar runs one job at a time under a per-request deadline, but
every chunk used the same `maxChars` budget and the words of a chunk were only
returned when that chunk's `done` frame arrived. `opus-route.ts` accumulates
those words into the take and only publishes them in `SharedOpusTake.timings`
when the whole synthesis returns; `word-timings-route.ts` waits for
`shared.value`, so the browser receives no timings until all chunks finish.
The browser painter already handles a timings list arriving late, but it has no
notion of a list that is still growing.

## Goals / Non-Goals

**Goals:**
- First timed words reach the browser within roughly a second of a long reply
  without changing the engine or its protocol.
- Every chunk update reaches the active highlight as soon as that chunk's words
  exist, with cumulative shifts onto the whole take.
- A subscriber that joins the in-flight take after some updates still gets the
  current progress instead of waiting for the final result.
- Existing cache entries and old callers stay valid.

**Non-Goals:**
- Streaming words before a chunk's terminal `done` frame inside the sidecar.
- Changing the audio formats, the cache schema version or stored payloads.
- Changing paint style, alignment heuristics or scrolling.

## Decisions

1. **Progressive split in `chunkSpeech` with an optional first-chunk budget.**
   Add an optional `firstMaxChars` parameter (defaulting to `maxChars` so
   existing callers and tests keep the old split). Streaming synthesis passes a
   warm-up budget of 120 characters; the effective first budget is
   `min(maxChars, 120)`, and the later warm-up budgets grow toward `maxChars`
   (×4 per chunk) instead of jumping straight to the full budget: the sidecar
   returns words only when a request finishes, so a full-budget second chunk
   would leave the painter waiting on audio the warm-up chunk could not cover.
   The chunker keeps the existing sentence/line/word/hard
   cut preference and guarantees `chunks.join('') === text` with every chunk at
   most `maxChars`. Roughly 20 words of the opening arrive after the first short
   request instead of after the whole reply.
   - Rejected: shrinking every chunk to 120-200 characters. Measured on the
     same 1135-character text, 200-character chunks produced 8 sidecar requests
     and about 0.2 s of extra pause on the joins for no benefit over one short
     first chunk followed by `maxChars` chunks; more requests also increase the
     chance of a deadline failure.
   - Rejected: moving chunk planning into RuVox. The sidecar contract is shared
     with other clients and the progress needs Host-side publication anyway; a
     protocol change is outside this repository's scope.
   - Rejected: keeping the first chunk at `maxChars`. A 4000-character reply
     would still delay all words until its single request finished.
   - Rejected: jumping from the warm-up budget straight to `maxChars` after the
     first chunk. Measured in the browser: the first sentence highlighted, then
     the highlight froze on one word for roughly the second sentence while the
     second (full-budget) request was still synthesizing. The ×4 ramp keeps
     every request shorter than the audio already buffered.

2. **Cumulative progress callback in the streamed synthesis.** Add
   `onTimings?: (update: TakeTimingsUpdate) => void` to `StreamEngineDeps`.
   After each chunk that added words, `synthesizeSpeechStream` calls it with
   `{ text: speakable, words: [...shiftedWords], complete: false }`; after the
   loop it calls it with `complete: true`. Snapshots copy the list so later
   chunks cannot mutate an already delivered update.
   - Rejected: polling the cache sidecar file while synthesizing. The file is
     written only at the end, and polling adds latency and disk churn.
   - Rejected: a second sidecar request per chunk only for timings. That would
     synthesize the same chunk twice.

3. **Progress channel in `InFlightTakes`.** `join` passes a `publish`
   callback to the leader's `start` function; the entry remembers the last
   published value and each `SharedTake` exposes `onProgress(listener)` which
   immediately replays that value to a late listener. Listener failures are
   swallowed so a broken response cannot fail the synthesis. Listener removal
   happens through the returned unsubscribe and when the entry is released.
   - Rejected: an EventEmitter on `SharedOpusTake`. The result object only
     reaches subscribers when `value` resolves, which is exactly the wait being
     removed.
   - Rejected: a separate progress map keyed by take in `index.ts`. It would
     duplicate the in-flight table's lifecycle, cleanup and subscriber counting.

4. **NDJSON on the timings route.** The route answers `200` with
   `content-type: application/x-ndjson; charset=utf-8` and one JSON object per
   line: `{ text, words, complete }`. Partial lines carry the cumulative list
   and `complete: false`; the final line carries `complete: true`. A cache hit
   is a single final line. With no words at all — no stored take, no in-flight
   take, a failed synthesis before any word, or a completed take without words —
   the answer stays `204`. If the synthesis fails after a partial line, the
   response ends without a final line; an unexpected failure before any line is
   still `500 internal`. The encoded route publishes the final `complete: true`
   update only after the encoder exits and the take is stored, so a failed
   encode leaves an incomplete stream rather than claiming complete timings; a
   late completion without progress falls back to the completed take's timings
   or the stored sidecar file.
   - Rejected: a JSON array streamed incrementally (`[\n{...},\n{...}]\n`).
     Parsing it incrementally requires tracking brackets and commas for no
     benefit, and a single cached line would not be a self-contained value.
   - Rejected: Server-Sent Events. It adds framing, event names and reconnect
     semantics the side channel does not need.
   - Rejected: keeping the single JSON object and polling it. It cannot deliver
     anything before the take ends.

5. **Optional `complete` on `TakeTimings`.** `complete?: boolean` is absent
   on final timings (stored files, old payloads and existing tests) and `false`
   only on partial updates. `parseTakeTimings` copies `complete: false` when
   the wire or cache payload carries it and omits it otherwise;
   `serializeTakeTimings` keeps writing only `{ text, words }`, so only final
   timings ever reach disk.
   - Rejected: a separate wire type with a required `complete`. It would force
     every cache reader, old test double and stored file to supply a flag and
     would break the existing single-object client contract.

6. **Incremental client updates.** `requestWordTimings(request, onTimings?)`
   reads the answer with a streaming `TextDecoder`, splits lines, parses each
   through `parseTakeTimings` and invokes `onTimings` for every parsed update,
   returning the final (or last arrived) timings. `SpeechPlayer.fetchTimings`
   forwards those updates to its `onTimings` option and calls it once with the
   returned value when a replacement loader never called back (keeping simple
   test loaders working); `SpeechSessionStore.onTimings` replaces the stored
   entry and refreshes the active highlight. `loadTimings` keeps its first
   parameter and receives an optional second callback.
   - Rejected: having the session subscribe to a custom stream object. The
     player owns the request's lifetime and already has the `onTimings` seam;
     keeping the callback there avoids exposing transport details to the store.
   - Rejected: only sending the final timings to the player. It would recreate
     the original delay.

7. **Hold the last known word on incomplete timings.** In `WordHighlighter.paint`
   a missing word on a finite non-negative position at or after the last
   arrived word's start, with `timings.complete === false`, resolves to the last
   arrived word instead of selecting none. Unknown or negative positions and
   missing timings still use the first-word fallback; complete timings (flag
   absent or `true`) keep the existing past-the-last-word fallback to the first
   word. `activeWord` itself stays unchanged because its contract is the
   complete sorted list.
   - Rejected: clamping the media position while timings are incomplete. The
     audio clock is authoritative and belongs to the player, not the painter.
   - Rejected: holding forever. Once the list is complete, the documented
     past-the-last-word rule must return.

8. **No cache schema bump.** The cache key already includes `maxChars`; the
   progressive split is an internal scheduling detail and the final stored
   audio and timings stay identical in meaning. Existing cache entries without
   `complete` parse as complete.
   - Rejected: bumping the schema version. It would invalidate every stored
     take for no change in the stored data.

## Risks / Trade-offs

- [One extra sidecar request per take and slightly longer total audio because
  of the short first chunk] → Accepted; the measured join pauses are small
  (a few hundred milliseconds across a 100-second take) and playback latency
  is already buffered.
- [A failed synthesis after partial lines leaves the browser with the last
  arrived partial list] → Accepted; the player clears it on take error/close,
  and the response lacks `complete: true` so the list is never treated as
  final.
- [More progress writes to the browser] → Snapshot lines are small (a few
  words per chunk) and are only sent when a chunk produced new words.
- [A late timings subscriber joining during a long synthesis sees one replay
  of the latest partial list] → Intended; the replay is exactly the state it
  missed and the following updates continue from there.

## Migration Plan

No stored data migration. Cache entries, client bundles that expect a single
timings object (the route still answers with a single self-contained NDJSON
line on a cache hit) and existing tests stay valid; the first partial update
arrives only while a non-trivial synthesis is in flight.

## Open Questions

- None; the warm-up budget (120 characters) can be tuned later from the same
  chunker parameter without changing the wire contract.
