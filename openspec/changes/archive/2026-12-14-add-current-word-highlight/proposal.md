## Why

The speech dock's third transport action scrolls the playing answer into view
and flashes an outline for 1.2 s. It answers "which answer is playing", not
"where in this answer is the voice right now" — the only question a reader
following a long reply actually has.

Painting that position directly into the answer is the dangerous shortcut: the
plugin does not own the rendering of an answer and cannot ask DSH to re-render
it, so a word wrapper, class or attribute left behind by a missed tick, an
exception or a row re-render stays visible until the page reloads. The feature
therefore has to paint the current word without writing anything into the
answer DOM, and has to obtain word positions the pipeline does not produce yet.

## What Changes

- The sidecar synthesizes through RuVox's `TimedEngine` and reports word timings
  in the terminal `done` frame, in request-text codepoints.
- The Host keeps those timings beside the cached Opus take, bumps the cache
  schema version, and serves them on a side-channel route keyed to the take;
  the WebM body stays a pure media stream.
- The browser half replaces the jump action with a latched current-word toggle:
  it fetches the take's timings, marks the word at the media position — or the
  first word when the position selects none — and paints it with the CSS Custom
  Highlight API (`::highlight(ru-tts-current-word)`) without adding, splitting
  or editing a node in the answer.
- Without the CSS Custom Highlight API the button scrolls to the answer without
  an outline and reports the toggle as unavailable; without timings it marks the
  first word and follows the position as soon as the timings arrive.
- **BREAKING** (internal): the protocol `done` frame gains a `words` list and
  the audio cache schema version increases, so takes stored by an earlier build
  are re-synthesized once.

## Capabilities

### New Capabilities

- `word-highlight`: painting the current spoken word in the rendered answer
  without touching its DOM, the rules that map a media position to a word, and
  the lifecycle that guarantees every exit removes the paint.

### Modified Capabilities

- `service-protocol`: `done` carries the word timings of the synthesis, in
  request-text codepoint ranges.
- `audio-cache`: cached takes keep their timings beside the WebM body, the
  schema version changes, and retention removes both files together.
- `local-engine-synthesis`: the Opus route reports the take key and a new
  side-channel route answers a take's timings; the timed synthesis path feeds
  both.
- `speech-ui`: the dock's jump action becomes a latched highlight toggle with
  `aria-pressed`, switching copy, a feature-detection fallback and an
  unavailable state.

## Impact

- `service/src/engine.rs`, `service/src/protocol.rs`, `service/src/main.rs`:
  timed synthesis and the `words` field of the terminal frame.
- `src/service.ts`, `src/tts.ts`, `src/opus-route.ts`, `src/audio-cache.ts`:
  wire parsing, timings storage and the timings route.
- `src/client/`: new highlight module, `speech-session.ts` latch and timings,
  `SpeechDock.tsx` button, `speech-player.ts` timings fetch, `api.ts`,
  `styles.ts`, `locales.ts`, `locale/*.json`.
- `service/README.md`, `CHANGELOG.md`, the specs above and their tests.
- No new dependency; the Custom Highlight API is a browser platform feature.

## Non-goals

- Sentence, paragraph or phrase highlighting; anything but the single current
  word.
- Auto-scrolling the transcript to follow the word after activation.
- Remembering the latch across takes, sessions or reloads.
- A class/span fallback for browsers without the CSS Custom Highlight API.
- Progressive word streaming from the engine (a RuVox trait change).
- Read-aloud of sidebar documents.
