## 1. Sidecar: timed synthesis

- [x] 1.1 Change `EngineChoice::load` and `SynthEngine` to hold `Box<dyn TimedEngine>`; confirm both engines implement the trait at the pinned RuVox revision.
- [x] 1.2 Make `prepare` return the whole `ProcessedText`; add a pure helper that maps `TimedWord` ranges through `mapping.get_original_range` into request-text codepoints and drops unmappable entries.
- [x] 1.3 Add a timed streaming path in `engine.rs` that collects words from `synthesize_timed` while forwarding PCM, and unit-test the mapping helper (expansion `42` → range of `42`, dropped out-of-range word, ordering).
- [x] 1.4 Add `WordTiming` and the `words` field of `Response::Done` in `protocol.rs`; update `main.rs` to emit it for streamed answers; add serialization tests (present when non-empty, absent when empty).
- [x] 1.5 Update `service/README.md` with the `words` field of `done`.

## 2. Host: wire and timings storage

- [x] 2.1 Parse `words` in `src/service.ts` (`synthesizeStream` returns them), with a test pinning the wire shape from the client side.
- [x] 2.2 Return the exact synthesized `text` and the timings from `synthesizeSpeechStream` in `src/tts.ts`; cover it in `tests/tts.test.mjs` / `tests/synthesize.test.mjs`.
- [x] 2.3 Add `AudioCache.putTimings` / `getTimings` over `<key>.words.json` with atomic writes, strict name validation and orphan cleanup; bump `CACHE_SCHEMA_VERSION` to 3.
- [x] 2.4 Include sidecar bytes in `stats`, retention and `clear`, treating audio plus sidecar as one take; extend `tests/audio-cache.test.mjs`.

## 3. Host: routes

- [x] 3.1 Run the encoded route through the timed synthesis, store the timings beside the audio and send `x-ru-tts-take-key`; extend `tests/opus-route.test.mjs`.
- [x] 3.2 Add `InFlightTakes.subscribe(key)` (non-starting join with a release handle) and its unit test.
- [x] 3.3 Add `POST /api/ru-tts/word-timings` (cached → 200, in-flight → join, otherwise 204; 405/400) and register it in `src/index.ts`; add `tests/word-timings-route.test.mjs`.

## 4. Browser: painter

- [x] 4.1 Add `src/client/word-highlight.ts`: codepoint-stable token index over the rendered row (block separators, skipped controls, hidden duplicates), spoken-token reconstruction from the timings text, alignment across omitted blocks with the coverage threshold, position-to-word search with the first-word fallback and the rAF paint loop with an idempotent `clear()`.
- [x] 4.2 Unit-test the pure pieces (index building over a stub tree, alignment across omitted blocks and coverage, active-word search around pauses and past the last word, the first-word fallback for missing timings and unknown positions, `clear()` idempotence).
- [x] 4.3 Add `requestWordTimings` to `src/client/api.ts` and fetch timings from `speech-player.ts` per take, exposing them through a callback and dropping them on close.

## 5. Browser: dock integration

- [x] 5.1 Keep the latch and the active take's timings in `speech-session.ts`; clear the paint on every exit (toggle off, close, take switch, error, session switch, `pagehide`, teardown).
- [x] 5.2 Replace the dock's jump action with the toggle: `aria-pressed`, switching tooltip, `data-ru-tts-highlight`, keyboard operation, one-shot scroll to the painted word (the first word when none) and the unavailable state; the read button is never outlined.
- [x] 5.3 Add the `::highlight(ru-tts-current-word)` rule to `styles.ts` and the new strings to `locales.ts` and `locale/*.json`; extend `tests/client-styles.test.mjs`.

## 6. Validation

- [x] 6.1 `nix develop -c just lint` clean (cargo fmt, clippy `-D warnings`, `tsc --noEmit`).
- [x] 6.2 `nix develop -c just test` green (node tests, cargo tests).
- [x] 6.3 Rebuild `lib/` (`npm run build`) and confirm `git diff --exit-code -- lib`.
- [x] 6.4 `nix develop -c just validate` (OpenSpec strict validation).
- [x] 6.5 Run the `dsh-ru-tts-reviewer` subagent over the branch diff and fix non-trivial findings.
- [x] 6.6 Propose the `CHANGELOG.md` entry and the commit/PR drafts for approval.
