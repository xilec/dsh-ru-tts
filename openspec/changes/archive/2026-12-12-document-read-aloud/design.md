# Design

## Context

DSH's file viewer is a tab type in the right Sidebar (`ui-sidebar-documentpreview`,
kind `text`). It owns a fixed 38px header with the path and its toolbar, and a
per-viewer body below it. Its extension points that matter here:

- `sidebar.right.tab.document.actions` — a session-scoped list rendered in the
  header once the file's Host path is known; the owner props carry only
  `absolutePath`, the standard props carry `sessionId`.
- the `file` context-menu target — the same family the preview's path and the
  sidebar tree rows already open, so one contribution reaches both.
- `shell.overlay` — a root list above the columns, and `sidebar.right`'s own
  panel markup (`[data-sidebar-right-open]`, `[data-sidebar-right-session]`).

The plugin already owns the pieces a document reader needs: the Host synthesis
routes, `SpeechPlayer` (MSE, pitch-preserving rate, buffered seek), the shared
player preferences, the engine-status mirror and the error-code mapping. DSH
exposes `remote.workspaceFiles` (Session-scoped, authorized text reads) to the
browser half, so the document text needs no new Host route.

Two facts constrain the surfaces:

- The Sidebar panel is `position: absolute` inside the frame column with
  `z-index: 10` normally and `40` fullscreen, while the frame's overlay layer
  (`shell.overlay`) sits at `20`. A dock rendered into `shell.overlay` would
  disappear under the fullscreen Sidebar.
- React portals are available (`react-dom` is a module-table external; the
  speech dock already portals into the composer seat), so a surface may render
  into DSH-owned DOM.

## Goals / Non-Goals

**Goals:**

- Two read-aloud entries for `.txt`/`.md`: a corner control over the document
  and one `file` context-menu action shared by the preview and the tree.
- One document player anchored to the bottom of the right Sidebar, full width,
  that never hides the end of the document.
- Whole-file playback over the existing streaming Opus route, starting from the
  selection when there is one.
- Voice and speed controls that reuse the existing preferences and engine state.

**Non-Goals:**

- Other preview types, rendered-layout reading, word-level highlighting.
- Segmented synthesis with a player per chunk, or per-segment seeking.
- Changes to the assistant dock, the answer queue or the model voice map.
- A Host file-reading route or a new sidecar protocol method.

## Decisions

### The corner control is a portal from a sensor in the header's action list

`sidebar.right.tab.document.actions` is the only seat that knows both the
document's Host path and its Session, and it is mounted per open preview. Its
occupant renders a zero-size invisible node and immediately resolves the preview
root from that node (`closest('[data-textpreview-state]')`, then
`querySelector('[data-textpreview-content]')`). The visible control is a portal
into that content row, absolutely positioned 8px inside its top-left corner, so
it sits over the document rather than in DSH's toolbar and takes no layout
space.

Rejected: the visible control inside `.externalActions` (owner's placement
requirement is the document's top-left; the header's right edge is DSH's
toolbar), and shadowing the text preview type for `.txt`/`.md` (would re-implement
Markdown, code and image viewers and lose DSH's renderer dropdown).

Rejected: a `shell.overlay` controller that discovers previews by scanning the
DOM. The sensor path gives exact `absolutePath` and `sessionId` instead of
parsing the displayed path label, and it unmounts with the tab.

The control is invisible until the pointer enters the preview content or the
control holds focus, and stays visible while its document is the active take —
the same reveal pattern as the answer overlay, so an 8px chip over the first
characters does not sit there permanently.

### The document text comes from `remote.workspaceFiles`

The take is started by a call that resolves the text first:

1. If a non-collapsed selection lies inside the preview's content element, speak
   that selection as plain text.
2. Otherwise read the document through `remote.workspaceFiles.read(sessionId,
   path, { offset })`, page by page with the Host choosing the page size (it
   refuses a page larger than its own configurable cap), joining pages with `\n`
   and stopping at `DOCUMENT_MAX_CHARS`. A `.md` file is sent as Markdown, a
   `.txt` file as plain text, so the Host's Markdown reduction runs only where
   markup exists.

The workspace-files face is mounted into the store once its Remote namespace
appears (`ctx.inject(['remote.workspaceFiles'])`), and until then a take fails
with a mapped failure line instead of blocking the plugin; the read itself is
DSH's authorized path, so the plugin adds no file-reading route and no Host
path validation of its own. A context-menu start for a file that is not open
first opens it through `ctx.sidebarRight.openResourceIn(sessionId, address)`
and then starts the take at once; the card waits up to five seconds for the
panel it portals into (and for the sensor that names the preview) and stops the
take if neither appears, so a start never keeps playing without a surface.

Rejected: a Host route that reads the Session workspace. It duplicates DSH's
authorization and containment rules for no benefit.

### The player is portalled into the open Sidebar panel

The player is a `shell.overlay` occupant that renders the same card into the
open panel element (`[data-sidebar-right-session="<id>"] [data-sidebar-right-open]`)
with `position: absolute; inset-inline: 0; bottom: 0`, so it spans the panel's
full width — including a split layout — and inherits the panel's stacking
context, which keeps it above the content in both the normal (10) and the
fullscreen (40) presentation. `pointer-events: auto` re-enables the panel's
`pointer-events: none` for the card, and its layer sits below dockkit's floating
panes (60) so a dragged-out pane still floats over it.

While the card is mounted the panel carries an inline `padding-bottom` equal to
the card's measured height, which shrinks the panel's content box (the panel is
a flex column with `top: 0; bottom: 0`, and dockkit hosts are `flex: 1 1 auto`
with `min-height: 0`), so every pane's content ends above the player and the
last document line stays reachable. The previous inline value is restored when
the card unmounts. This is the whole clearance mechanism: no spacer injected
into renderers, no change to DSH's own sheets.

A `MutationObserver` on `document.body` watches `data-sidebar-right-open`,
`hidden` and child-list changes; a layout effect tied to the panel element stops
the take the moment the column goes away, and a debounced check stops it when
the document's preview is gone (the preview marks itself with
`data-ru-tts-document`). A player without a surface must not keep playing, and a
take started from the file tree gets five seconds to find its column first.
The card sits on the panel at `z-index: 45`: above the panel's docked content
(`10`, `40` in the fullscreen presentation) and below the frame's floating panes
(`60`), so a float still covers the card rather than being covered by it.

Rejected: a fixed-position card in `shell.overlay` (hidden under the fullscreen
panel), and a card inside the preview body (per-pane, not the Sidebar's full
width).

### The take is one stream, fed by request-sized chunks

The Host gains `format` and `budget` on the synthesis request:
`format: 'text'` skips `toSpeakableText`, `budget: 'document'` clamps to
`DOCUMENT_MAX_CHARS` (200 000) instead of `maxChars`. The sidecar runs one job
at a time and every request carries a deadline, so a document cannot travel as
one request: a long file would outlive the deadline and hold the worker against
the replies queued behind it. The streamed path therefore splits the prepared
text at sentence ends into request-sized chunks whose concatenation is the
original text, asks the engine for them in order and feeds their frames into
the same response, with each chunk's word timings shifted onto the whole text's
clock. One player, one seekable take, one cache entry — the boundary is only
between sidecar jobs.

Rejected: one request for the whole document (the deadline above). Rejected: a
segment queue with a player per chunk. It buys a smaller first request but costs
segment boundaries, partial-cache churn and cross-segment seeking, and the issue
asks for neither.

The encoded route's cache fingerprint gains `format`, `budget` and
`maxChars`, so a clamped reply, a re-clamped reply and a document read of the
same text cannot serve each other's audio.

### One document store, the existing player, shared claims

`document-speech.ts` mirrors `SpeechSessionStore` as an external store: the
document identity (session, path, title), the spoken text, one `SpeechPlayer`,
the failure, and playback state. It claims the global playback slot through
`playback.ts`, so starting a document pauses an assistant take and the reverse,
and the card closes it on `pagehide`. Rate and volume come from the shared
`player-prefs` store; the chosen document voice is a separate browser-storage
preference (`ru-tts.document.voice`) applied only when the engine lists it.

Changing the voice while a take runs closes the player and starts the same text
again from its beginning: the route synthesizes one text per request, so there
is no cheap position to resume from; restarting is honest and bounded.

### The context menu resolves per target

One `ctx.contextMenus.register({ id, target: 'file', resolve })` contribution
returns no action unless the path's lowercased suffix is `.txt` or `.md`. Engine
readiness is deliberately not part of that decision: the speak action also offers
itself before the first status read, and a take that cannot synthesize reports a
coded failure in the player. The action's `run` first reveals the
file with `openResourceIn(sessionId, address, { destination: 'sidebar' })` — the
address is the Session file resource of that absolute path — and then starts the
take; a Sidebar that refuses the address leaves the take to whatever panel is
already open, and the player reports what it cannot do. Localized labels are
computed in `resolve`, so a locale change applies at the next menu opening, and
the plugin contributes an icon through `contextMenu.icon` keyed by its action
icon.

### Files

- `src/client/document-config.ts` — the extension set, the budget re-export and
  the pure decisions (format, title, menu visibility).
- `src/client/document-text.ts` — selection extraction and paged reading over an
  injected `read` call (unit-testable without a DOM or a Session).
- `src/client/document-prefs.ts` — the remembered document voice.
- `src/client/document-speech.ts` — the document take store.
- `src/client/document-status.ts` — the card's status line, pure and table-tested.
- `src/client/voice-options.ts` — gains the shared voice label the card uses.
- `src/client/document-placement.ts` — DOM markers, panel lookup and the card's
  rect/clearance math in one module.
- `src/client/DocumentControl.tsx` — the sensor and the corner control.
- `src/client/DocumentDock.tsx` — the player card (reuses `PlayerBar`).
- `src/client/context-menu.ts` — the `file` contribution and its icon.
- `src/normalize.ts`, `src/tts.ts`, `src/index.ts`, `src/opus-route.ts` — the
  `format`/`budget` path and the cache fingerprint.

## Risks / Trade-offs

- **DSH-internal DOM markers drift** (`data-textpreview-*`, `data-sidebar-right-*`,
  the `remote.workspaceFiles` namespace shape) → all of them live in
  `document-placement.ts` and `document-text.ts`; the browser suite opens a real
  `.md`, starts a take and asserts the card geometry, so a DSH pin bump that
  renames a marker fails one test instead of shipping a detached overlay.
- **Panel padding interferes with DSH's slide transition or its own inline
  styles** → set and restore one property, idempotently, and assert in the
  browser suite that the panel height returns to its previous value after close.
- **The sensor's invisible node makes `.externalActions` take layout when no
  other occupant exists** → the shipped `ui-open-in-app` already occupies that
  list in every preview, so visible layout does not change; if a profile removes
  it, the cost is the container's two 6px margins.
- **A 200 000-character document holds a long-lived request and buffered audio**
  → the budget clamps it, the player is seekable in the received audio, stop and
  close cancel the sidecar through the route's existing disconnect path, and the
  audio cache keeps the completed take evictable.
- **Voice restart discards progress** → documented in the player's voice control
  title; playback restarts from the same spoken text (selection or whole file).
- **A selection may be stale when a context menu is used** → only the preview's
  own control and menu read the live selection, and it must be anchored inside
  that preview's content; the tree row always reads the whole file.
- **A preview drawn in a floating pane has no Sidebar panel to host the card**
  → the corner control starts nothing there (the context menu asks the Sidebar
  for a pane first, and the card stops a take whose panel never appears), so a
  take never plays without a surface; the trade-off is a control that does
  nothing in that one layout.

## Migration Plan

No data or settings migration. The new request fields are optional and default
to the current behavior, so an older browser half against a newer Host (or the
reverse) keeps working: unknown fields are ignored by the receiving side, and
the document surface simply fails with the mapped engine error when the Host
does not accept the budget.

## Open Questions

- Should the player offer a per-document speed that overrides the shared one?
  Current decision: it shares the saved speed with the assistant player.
- Should a stopped document remember its position across a reopen? Current
  decision: no; a stopped player restarts from the start of the spoken text.
