## 1. Progressive chunks and streamed progress

- [x] 1.1 Add an optional first-chunk budget to `chunkSpeech` in `src/speech-chunks.ts`, keeping `chunks.join('') === text`, the `maxChars` limit and the sentence/line/word cut preference
- [x] 1.2 Add the cumulative timings progress callback to `StreamEngineDeps` and emit `complete: false` after each chunk and `complete: true` at the end of `synthesizeSpeechStream` in `src/tts.ts`; use the 120-character warm-up budget on the streamed path
- [x] 1.3 Optionally carry `complete: false` through `TakeTimings` in `src/word-timings.ts` and `parseTakeTimings`, keeping serialization final-only

## 2. In-flight progress and the encoded route

- [x] 2.1 Pass a `publish` callback to the leader in `InFlightTakes.join` and expose replaying `onProgress` listeners on `SharedTake` in `src/inflight-takes.ts`
- [x] 2.2 Forward partial timings from `synthesizeSpeechStream` in `src/opus-route.ts` and publish the final `complete: true` update after the encoder exits and the take is stored
- [x] 2.3 Type the shared in-flight table in `src/index.ts` and the routes for the progress payload

## 3. Streaming timings route

- [x] 3.1 Rewrite `src/word-timings-route.ts` to emit NDJSON: single final line on a cache hit, partial and final lines from in-flight progress, 204 without words, incomplete response on a failure after a partial line, and unchanged 405/400/500 guards

## 4. Client updates

- [x] 4.1 Read the NDJSON answer incrementally in `requestWordTimings` in `src/client/api.ts` and invoke the optional update callback for each parsed line
- [x] 4.2 Forward timings updates from `SpeechPlayer.fetchTimings` in `src/client/speech-player.ts` and keep the stored timings in `SpeechSessionStore.onTimings` refreshed per update
- [x] 4.3 Hold the last arrived word in `src/client/word-highlight.ts` while `complete: false` and the position is past it, keeping the first-word fallback for complete timings

## 5. Tests

- [x] 5.1 Cover progressive chunking, the warm-up budget and streamed timings updates in `tests/speech-chunks.test.mjs`
- [x] 5.2 Cover progress publication, late listener replay and cleanup in `tests/inflight-takes.test.mjs`
- [x] 5.3 Cover NDJSON partial/final lines, cache hits, 204 paths, incomplete failures and guards in `tests/word-timings-route.test.mjs`
- [x] 5.4 Cover the optional `complete` flag parsing and serialization in `tests/word-timings.test.mjs`
- [x] 5.5 Cover the incremental client parser and player/session updates in the client tests
- [x] 5.6 Cover holding the last known word on incomplete timings and the complete fallback in `tests/word-highlight.test.mjs`

## 6. Validation

- [x] 6.1 Run `nix develop -c npm run build` and confirm `lib/` is rebuilt from source
- [x] 6.2 Run `nix develop -c just lint`, `nix develop -c just test` and `nix develop -c just validate`
- [x] 6.3 Run the relevant e2e suites for streamed and encoded playback where the environment allows