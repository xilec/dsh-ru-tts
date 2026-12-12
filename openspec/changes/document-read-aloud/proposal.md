# Document read-aloud

## Why

An assistant reply can be read aloud, but a `.txt` or `.md` document opened in
the file viewer has no read-aloud entry: the listener has to copy the text out
of DSH. The plugin already owns a local engine, a streaming Opus route and a
pitch-preserving browser player, so what is missing is the document surface and
the text plumbing, not synthesis.

## What Changes

- A read-aloud control in the top-left corner of an open `.txt`/`.md` preview:
  it reads the current selection, falls back to the start of the document, and
  stops a running take.
- A "Read aloud" action in the file context menu, on the preview's path and on
  a file row in the sidebar tree, for those two extensions only.
- A document player above the bottom edge of the right Sidebar: full Sidebar
  width over split panes, showing the document title and playback status, with
  play, pause, stop, seekable progress including the buffered band, a voice
  selector, playback speed, volume and a close control.
- The player is an overlay. While it is open the Sidebar reserves the player's
  height, so the last lines of a document scrolled to its end are not hidden
  under it.
- The Host accepts document text: a `.txt` read skips presentation-Markdown
  stripping, and a document read bypasses the reply character clamp under its
  own larger budget, so a whole file is spoken rather than its opening.
- Document text is read through DSH's workspace-files client API, so the
  plugin adds no new file-reading route.

### Non-goals

- Other preview types: PDF, Office, images, code pages, HTML.
- Reading rendered layout as such: tables as tables, diagrams, syntax
  highlighting, word-level highlighting.
- Sentence-level seeking outside the received audio, or segmented synthesis
  with per-segment replay.
- Changes to the assistant-reply queue, the speech dock or the model voice map.
- A new sidecar protocol method, engine option or downloaded asset.

## Capabilities

### New Capabilities

- `document-reading`: read-aloud for `.txt`/`.md` previews — the entries, the
  text source and its preparation, the document player and its controls, the
  overlay placement, and the clearance that keeps the document's end visible.

### Modified Capabilities

- `local-engine-synthesis`: request text preparation gains the document case —
  plain text skips Markdown stripping and a document read uses its own
  character budget instead of the reply clamp.
- `audio-cache`: the take fingerprint gains the markup form, the budget and the
  reply clamp, so a document read, a reply and a re-clamped take never replay
  each other.

## Impact

- Browser half: a document take store and player, a corner control registered
  in `sidebar.right.tab.document.actions`, a player registered in
  `shell.overlay`, a context-menu contribution for the `file` target, paged
  workspace-file reads, styles and locale copy.
- Host half: two synthesis request fields and the text-preparation path in
  `src/normalize.ts` and `src/tts.ts`, carried by the WAV and streaming routes.
- DSH coupling: the two overlays are placed against DSH-internal DOM markers
  (the preview body and the open right-Sidebar panel), the same risk class as
  the existing composer-seat marker; the browser suite is the canary.
- Specs: new `document-reading`; deltas on `local-engine-synthesis` and
  `audio-cache`.
- Docs: `README.md`, `CONTEXT.md` terms and the `CHANGELOG.md` entry, shown to
  the owner as a diff.
