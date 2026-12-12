# Tasks

## 1. Host request vocabulary

- [x] 1.1 Add `DOCUMENT_MAX_CHARS = 200_000` and the optional `format`
  (`markdown` | `text`) and `budget` (`reply` | `document`) fields to the shared
  synthesis types in `src/settings.ts`.
- [x] 1.2 Add one preparation helper in `src/normalize.ts` that applies the
  format and the budget, and route both `synthesizeSpeech` and
  `synthesizeSpeechStream` through it; keep the empty-text rejection.
- [x] 1.3 Extend `tests/normalize.test.mjs` and `tests/synthesize.test.mjs` with
  the plain-text, document-budget, still-clamped and empty cases the delta spec
  names.

## 2. Host routes and cache

- [x] 2.1 Parse `format` and `budget` in the one-shot route, the PCM stream
  hander and the encoded Opus route; reject unknown values with `bad-request`.
- [x] 2.2 Add both fields to the encoded route's cache fingerprint and pin it in
  `tests/opus-cache.test.mjs` (same text with and without the document budget is
  two entries).
- [x] 2.3 Cover the fields in `tests/stream-route.test.mjs` and
  `tests/opus-route.test.mjs`: a document request reaches the sidecar with the
  whole plain text.

## 3. Browser decisions and text

- [x] 3.1 Add `src/client/document-config.ts`: the `.txt`/`.md` extension set,
  the title from a path, the request format for a whole file, the Session file
  address and the path comparison; pin each in `tests/document-config.test.mjs`.
- [x] 3.2 Add `src/client/document-text.ts`: selection text inside a preview
  element, and the paged workspace read joined in file order with the budget cut
  and its truncation flag; unit-test both with injected fakes in
  `tests/document-text.test.mjs`.
- [x] 3.3 Add `src/client/document-prefs.ts` for the remembered document voice;
  a Sensor registry is not needed, because the preview's header slot mounts one
  sensor per open document and the sensor itself carries the path.

## 4. Document take store

- [x] 4.1 Add `src/client/document-speech.ts`: an external store with the
  document identity, one `SpeechPlayer`, text resolution, play, pause, stop,
  seek, rate, volume, mute, close and voice change, claiming the shared playback
  slot and releasing it on stop, close and replacement.
- [x] 4.2 Pin the transitions in `tests/document-speech.test.mjs` with a fake
  player and a fake reader: start from selection, start from the file, stop
  leaves the take resolvable, close clears it, a second document replaces the
  first, a voice change restarts the same text, truncation is kept, failures map
  to codes.
- [x] 4.3 Add the remembered document voice preference and reuse the shared
  `player-prefs` rate and volume; the take store seeds itself from those prefs
  and the player card keeps them in sync.

## 5. Corner control and context menu

- [x] 5.1 Add `src/client/DocumentControl.tsx`: the header sensor that resolves
  the preview content element and portals the corner control into it, with the
  hover, focus and active-take visibility states, the `.txt`/`.md` gate and the
  start/stop click.
- [x] 5.2 Add `src/client/context-menu.ts`: the `file` target contribution that
  resolves one "Read aloud" action for `.txt`/`.md`, reveals the file through
  `sidebarRight.openResourceIn` and starts the take; unit-test the resolver in
  `tests/document-menu.test.mjs`. Engine readiness is not part of the decision —
  the player reports a coded failure instead.
- [x] 5.3 Add `src/client/document-placement.ts` with the DOM markers, the open
  panel lookup and the card geometry; unit-test the pure geometry and the marker
  selectors against a minimal DOM double.

## 6. Document player and clearance

- [x] 6.1 Add `src/client/DocumentDock.tsx`: the `shell.overlay` occupant that
  portals the card into the open Sidebar panel at `z-index: 45`, shows the
  title, status, transport, stop, progress, voice selector, speed and volume
  controls, the truncation note, the failure line and close.
- [x] 6.2 Reserve the card's height on the panel while it is mounted and restore
  the previous inline value on unmount; stop the take when the panel closes,
  loses `data-sidebar-right-open`, the document leaves the Sidebar, or no panel
  appears after the start.
- [x] 6.3 Extend `src/client/styles.ts` and `src/client/locales.ts` with the
  corner control, card, voice row, status line and failure copy, and add the
  copy to `locale/en.json` and `locale/zh.json` (both carry the English
  dictionary).

## 7. Wiring

- [x] 7.1 Register the new seats in `src/client/index.ts`: the corner control in
  `sidebar.right.tab.document.actions`, the card in `shell.overlay`, the context
  menu contribution behind an optional `ctx.inject` for `contextMenus` and
  `sidebarRight`, the menu icon in `contextMenu.icon`, and the status warm-up.
- [x] 7.2 No new `dsh.client.inject` entry is needed: the registrations are
  declaration-aware and the module table is unchanged, so the bundle purity gate
  stays green.

## 8. Browser suite and manual verification

- [x] 8.1 Add `tests/e2e/document.test.mjs`: open a `.md` fixture from the
  session workspace, start from the context menu, assert the request carries the
  Markdown on the document budget, the card's geometry against the Sidebar
  panel, the height reservation and the last line above the card, then close and
  assert the panel height is restored.
- [x] 8.2 Cover the context-menu stop path in the same suite with a `.txt` file:
  the first action opens the preview and reads plain text, the second stops it.
- [x] 8.3 Run the suite against a headless browser and record the result in the
  PR notes. `just e2e-document` passes 2/2 against a fresh home: the entry opens
  the right Sidebar and its `Workspace files` card (rows are `data-files-entry`,
  not tree items), then drives the corner control, the menu and the card. The
  run surfaced two wiring defects that unit tests now pin: a slot registration
  called its methods unbound (`Cannot read properties of undefined (reading
  'ctx')`, fixed in `client/registration.ts` with
  `tests/client-registration.test.mjs`), and a stopped take stayed active, so the
  corner control kept offering the stop action instead of the start (fixed with
  `documentTakeRunning` and its table in `tests/document-speech.test.mjs`).

## 9. Docs and validation

- [x] 9.1 Update `README.md` and `CONTEXT.md` with the document surface and its
  terms; the `CHANGELOG.md` entry is drafted for the owner.
- [x] 9.2 Run `just lint`, `just test`, `just validate`, `npm run build` and
  confirm `git diff --exit-code -- lib` is clean.
- [x] 9.3 Run `dsh-ru-tts-reviewer` over the branch diff and address its
  non-trivial findings: seven passes, no blockers, the should-fix and nit fixes
  are in this branch. One branch is reviewed but not pinned by a test: a replay
  from the card after the document's preview moved away. The preview stays
  mounted in a hidden tab (so the sensor does not disappear), and closing that
  tab from the Files surface is outside this suite; the flag that makes the
  replay a new take is cleared in the same branch that stops the take
  (`DocumentDock`'s sensor check).
