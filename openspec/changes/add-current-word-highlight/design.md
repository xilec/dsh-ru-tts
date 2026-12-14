## Context

The pipeline has no word positions: the sidecar calls
`StreamingEngine::synthesize` (`service/src/engine.rs`), protocol v1 carries no
timing frame, and the browser player state has only `currentTime` and
`duration`. The dock's jump action used to mutate the speak overlay twice
`ru-tts-jumpTarget`, then a timer removed it), which is the pattern the new
toggle must not repeat.

RuVox already ships the pieces: `TimedEngine::synthesize_timed` (both engines
implement it) appends `TimedWord { start, end, start_char, end_char }` in
normalized-text codepoints, and `ProcessedText.mapping.get_original_range`
maps a normalized range back to the text the pipeline received. The pinned
RuVox revision has all of it.

The browser half already finds an answer's row through
`[data-chat-flow-kind="assistant-step"]` (`SpeakOverlays.tsx`) and its speak
entry exposes `data-ru-tts-message` (`SpeakAction.tsx`), so the row of the
active take is addressable without a new DSH contract.

## Goals / Non-Goals

**Goals:**

- Paint the word under the media position while a latched toggle is on, with no
  node, attribute or class written into the answer.
- Make every exit an idempotent `CSS.highlights.delete`; a stale range cannot
  leave a visible mark.
- Keep the feature available at every take state (loading, playing, paused,
  buffering, after seek, after `previous`/`next`), degrading to the first word
  when timings are missing and to a scroll without an outline when the platform
  API is missing.
- Carry timings through the existing pipeline: sidecar `done` frame, cached
  take, side-channel route, browser per-take state.
- Stay compatible with a sidecar built before this change and with cache
  entries that predate the schema bump.

**Non-Goals:**

- Progressive word streaming from the engine (that is a `tts-engine` trait
  change in RuVox).
- Any fallback that writes into the answer DOM.
- Auto-scroll following the word, and persistence of the latch.

## Decisions

### Timed synthesis lives in the sidecar, once per streamed take

`SynthEngine` holds `Box<dyn TimedEngine>` (both engines implement it) and the
streamed path calls `synthesize_timed`, collecting `TimedWord`s while the PCM
frames stream. The WAV path keeps the untimed `synthesize`: it is only the
fallback for browsers without a media source, pays a per-word duration estimate
and never feeds a highlight.

`prepare` returns the whole `ProcessedText` instead of dropping `mapping`, and
a new pure helper maps each word through `get_original_range`, yielding
codepoint ranges in the text the sidecar received. Ranges that do not fit the
request text are dropped rather than clamped.

*Rejected:* a second synthesis for timings — doubles the cost and the take
would no longer match its audio.

### The `done` frame carries `words`; the protocol revision stays 1

`Response::Done` gains `words: Vec<WordTiming>` (`start`, `end`, `start_char`,
`end_char`), skipped when empty. This is an additive optional field: an older
Host ignores it, a newer Host facing an older sidecar sees no words and marks
the first word. Bumping `PROTOCOL_VERSION` would refuse a whole profile's
playback for a cosmetic capability, and the Host's revision check exists to
prevent misaligned *contract* calls, not additive fields.

*Rejected:* a separate `timings` response after `done` — a second request per
synthesis and two states to keep consistent; a revision bump — needless
breakage.

### Timings are stored beside the cached take

`AudioCache` gains `putTimings(key, payload)` / `getTimings(key)` over a sibling
`<textHash>-<settingsHash>.words.json`, written after the `.webm` with the same
atomic temp-plus-rename rule. `CACHE_SCHEMA_VERSION` becomes 3 so takes stored
by the previous build miss once and are re-synthesized with timings. Retention,
`stats` and `clear` treat the pair as one entry: evicting an audio file removes
its sidecar, and an orphaned sidecar is not reported as cached audio and is
deleted by cleanup.

*Rejected:* stuffing JSON into the WebM body — the body must stay a pure media
stream for `SourceBuffer`; a separate timings directory — two retention
policies and two scopes to keep aligned.

### The browser asks for timings with the take's own request on a side route

`POST /api/ru-tts/word-timings` accepts the same `{text, voice, model}` body,
resolves the same cache key, and:

1. answers from the sidecar file when the take is cached;
2. otherwise subscribes to the in-flight take for that key
   (`InFlightTakes.subscribe`, a new non-starting join) and answers when the
   shared synthesis finishes and its timings are stored;
3. answers `204` when neither exists, so the player marks the first word
   and retries when the next take starts.

The Opus route also sends `x-ru-tts-take-key` so the browser can name the take
in diagnostics; the route identity itself stays the request body, so no raw
text ever reaches a URL.

*Rejected:* polling a timings endpoint — a timer per take and a race against
the store; a second WebSocket/SSE channel — a new transport for one payload.

### The painter is one registry entry, driven by the media clock

`src/client/word-highlight.ts` owns: the take's timings, the rendered index of
the active answer row, the alignment between spoken and rendered tokens, and a
`requestAnimationFrame` loop. While the latch is on, each frame binary-searches
the sorted timings for `currentTime` (an interval contains the position; a gap
resolves to the upcoming word). A position before the first word's start, at or
past the last `end`, or not finite selects no word, and the paint rests on the
first word of the answer. While a word is selected, a row aligning fewer than
half of its spoken tokens, a row over the alignment budget, or a word the row
does not render clears the paint. The controller
keeps one long-lived `Range`, moves its boundaries on a word change, and
registers one `Highlight` under `ru-tts-current-word` on the first paint; it
does not `set()` the name again while the entry exists.
Turning off and every teardown call one idempotent `clear()` that deletes the registry
entry; a fresh mount deletes it before anything else.

*Rejected:* a `timeupdate` listener — fires at 4 Hz and only on the media
element, so a seek animation or a rate ramp would lag; a React state per
frame — a render per frame.

### Locating the word in the rendered answer

Per (answer, DOM generation) the painter builds an index from the visible row
that contains `[data-ru-tts-message="<id>"]`:

- `TreeWalker` over text nodes, skipping the plugin's own controls
  (`.ru-tts-root`), code-copy buttons and rows without layout
  (`getClientRects().length === 0`);
- a separator at block boundaries and none at inline ones, decided by the
  lowest common ancestor of consecutive text nodes;
- each segment keeps its codepoint start/end and node, so a range can start and
  end in different text nodes (`**cur**rent` stays one word);
- tokenisation on whitespace with punctuation stripped and case folded.

The spoken tokens come from the timings' request text sliced by codepoint
ranges, never from `TimedWord.word` (the normalized spelling). Alignment is the
longest common subsequence of the normalized tokens, computed over the shared
vocabulary only: runs that only one side carries (a table announced as one
note, a code fence replaced by a note, a stripped link target) are skipped in
either direction instead of stranding a cursor, so the words after such a block
still map. A spoken token with no rendered counterpart is dropped, and while
fewer than half of the spoken tokens align the answer gets no highlight at all
instead of a wrong one; a position without a selected word still marks the
first word.
The quadratic step is capped at 9,000,000 shared-vocabulary pairs (Hirschberg
with linear memory: about 30 ms at 3000×3000), so a pathological row is left
unpainted instead of blocking the paint loop.

*Rejected:* matching on normalized text and offsets — the rendered DOM has
neither; aligning per frame — the DOM generation, not the clock, decides it.

### The latch lives in the session store

`SpeechSessionState` gains `highlight: boolean` and the active take's timing
payload; `setHighlight` flips the latch and tells the painter to enable or
clear. Take switch, close, player error, session switch, `pagehide` and client
teardown all clear the paint before they change the take, so the button and the
painter cannot disagree. The dock renders the third action as
`aria-pressed={highlight}`, swaps its tooltip between "Highlight current word"
and "Stop highlighting", and exposes
`data-ru-tts-highlight="off|on|unavailable"` on the dock for the browser suite.
Activation also scrolls once: to the current word, to the first word when
the position selects none, or to the answer row when a selected word cannot be
painted. The read button is never outlined.

## Risks / Trade-offs

- **Timings arrive only when synthesis completes.** For an answer whose audio
  is produced slower than real time the highlight starts late in playback; the
  toggle marks the first word meanwhile. A progressive word sink
  would fix it and is explicitly out of scope.
- **Alignment quality depends on how Markdown renders.** Tables flattened to
  `a, b, c.`, `brief` code blocks replaced by "Код пропущен." and inline
  markup make the sequences diverge; the coverage threshold prefers no
  highlight over a wrong one while a word is selected, so some answers will
  never highlight during playback; wordless positions still mark the first word.
- **DSH row internals are not a published API.** The selector is already load
  bearing for the speak overlay; the browser suite is the canary when the DSH
  pin moves.
- **A second HTTP request per take.** It is cheap, joined to the same work, and
  absent when the platform lacks `CSS.highlights` or the button is never used.
- **Schema bump re-synthesizes existing takes once**; the cache is derived
  data, so this is an accepted cost.
- **Engine timing accuracy** varies; the spec only requires monotonic,
  non-overlapping word intervals, which the engine contract guarantees.

## Migration

No data migration: the cache is derived and the schema bump invalidates it. A
sidecar without `TimedEngine` support is impossible at the pinned RuVox
revision, and a sidecar without the `words` field degrades to the first word.
