## 1. Reply-row projection and finish detection

- [x] 1.1 Add `replyRows(snapshot, fallbackModel)` to `src/client/chat-text.ts`: node key, status, durable id, joined prose and resolved model for every reply-bearing Assistant node
- [x] 1.2 Add the pure `finishedVisibly(previous, rows, visible)` helper and the row/status types in `src/client/overlay-state.ts`
- [x] 1.3 Unit-test first observation, `running` to `settled`/`interrupted`, invisibility, a missing durable id and a departed row

## 2. Overlay manager and button

- [x] 2.1 Add `SpeakOverlays` in `src/client/SpeakOverlays.tsx`: rows from the snapshot, relevance-filtered `MutationObserver`, animation-frame-coalesced row sync, row class and one absolutely positioned container per Assistant row
- [x] 2.2 Add the flash state: remember the last status per row, flash only an observed finish of a mounted row inside the transcript viewport, one timer per row, reset on session switch
- [x] 2.3 Add the flat button component: tooltip, loading state, play/pause toggle through `speechSession`, message identity attribute, Enter/Space and focus visibility
- [x] 2.4 Add styles for the row class, container, hidden/revealed/flash states, `hover: none` devices and reduced motion
- [x] 2.5 Register the manager in `conversation.input.dock` and type its props in `slots.ts`

## 3. Remove the header entry

- [x] 3.1 Delete `SpeakStartAction.tsx`, its slot registration and the `compact` branch of `SpeakAction`
- [x] 3.2 Drop the `ru-tts-processRow`, `ru-tts-headerAction`, `ru-tts-startMount`, `ru-tts-startAction*` and `ru-tts-startEntry` styles and the unused `synthesize` injection

## 4. Tests and docs

- [x] 4.1 Add `tests/overlay-state.test.mjs`
- [x] 4.2 Add `tests/e2e/speak-overlay.test.mjs` without the engine: intermediate and closing rows, no header icon, flash/hover/focus, per-message request body
- [x] 4.3 Rewrite the GUI suite placement assertions around the overlay and extend the GUI e2e recipe
- [x] 4.4 Rebuild `lib/` and keep the generated bundle with the source
- [x] 4.5 Add the `CHANGELOG.md` entry under Unreleased as an additive proposal

## 5. Verification

- [x] 5.1 Run `just lint`, `just test` and `just validate`
- [x] 5.2 Run the new browser suite and, when the engine is available, the GUI suite; capture a screenshot
- [x] 5.3 Check the committed `lib/` against a fresh build, review the branch diff and archive the change
