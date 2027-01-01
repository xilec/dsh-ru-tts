## 1. Shared preference

- [x] 1.1 Add `highlight` to `PlayerPrefs` in `src/client/player-prefs.ts`, backed by `ru-tts.highlight` in best-effort `localStorage`, default `false`, with `setHighlightPref` and `usePlayerPrefs` exposure

## 2. Session store binding

- [x] 2.1 Seed the effective highlight latch from `readPlayerPrefs()` in `SpeechSessionStore.play()` when the active take changes, and enable/disable `WordHighlighter` accordingly without automatic scrolling
- [x] 2.2 Make `SpeechSessionStore.setHighlight(on)` persist the preference through `setHighlightPref` while keeping the effective latch bound to an active take and a capable browser
- [x] 2.3 Keep `closeAll()`, `syncSession()` and take errors clearing only the effective latch and paint, never the persisted preference

## 3. Tests

- [x] 3.1 Cover the `ru-tts.highlight` storage default, persistence and blocked storage in `tests/player-prefs.test.mjs`
- [x] 3.2 Cover cross-take, auto-advance, session-switch, close, error and reload behaviour of the latch in `tests/speech-session.test.mjs`

## 4. Validation

- [x] 4.1 Run `nix develop -c just lint`, `just test`, `just validate`, and rebuild `lib/` so generated output matches source
