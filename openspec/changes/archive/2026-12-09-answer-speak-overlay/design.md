## Context

DeepSeek Harness 0.2.3-alpha.4 renders every reply-bearing Assistant step as a
stable row:

```
<div data-chat-flow-kind="assistant-step" data-chat-node-key="14:assistant-step1:1"
     data-chat-group-part="response" data-chat-turn="1">
```

Intermediate replies and the closing answer share that shape; folded process
rows carry the `hidden` attribute, and a node's reasoning part is a second row
with `data-chat-group-part="reasoning"`. The Chat snapshot behind the DOM
exposes each node's status (`running` / `settled` / `interrupted`), its text
blocks, its durable message id once finalized, and the model that produced it.

The plugin's current top entry (`SpeakStartAction`) mounts into the
`[data-chat-flow-kind="turn-process"]` header, which is the collapsed process
row of the Turn, and falls back to the final answer's node only when that header
is absent. That placement is the reported defect. The session dock already owns
playback and the queue; `speechSession` already accepts any finalized message
id, and `speechQueue` already includes intermediate replies, so the overlay only
needs a reliable row anchor and the message's prose.

## Goals / Non-Goals

**Goals:**

- One flat speak button at the start of every visible reply-bearing Assistant
  message, independent of the Turn-process disclosure.
- Discover it on completion (about two seconds), on hover, and on keyboard
  focus; hide it otherwise without losing the hit area or the tab stop.
- Speak exactly the message the button belongs to and keep the existing dock
  behavior.
- Remove the header icon and its mount.

**Non-Goals:**

- A new slot, a Host change, a protocol change or a settings switch.
- Reading reasoning, tool calls, command rows, context rows or user messages.
- Autoplay, persistent active-state visibility or a redesign of the dock and
  the action strip.
- Upstream DSH changes: the overlay works with the DOM and snapshot surface the
  installed release already provides.

## Decisions

1. **Overlay layer over the message row, not a header icon.** The only seat the
   plugin owns in Chat is `conversation.chat.assistant-actions`, and DSH renders
   it once per Turn in the tail strip under the closing answer; the
   `conversation.chat.node` keyed seat replaces the official renderer instead of
   decorating it. A manager that finds Assistant rows and portals a button into
   each is therefore the least invasive anchor. Rejected: keeping the header
   icon (the reported defect), replacing the `assistant-step` renderer
   (reimplements Chat's Markdown and couples the plugin to internals), and
   inserting a synthetic row into the flow (virtualization and ordering hazards).

2. **One session-scoped manager, registered in `conversation.input.dock`.** The
   slot already receives `sessionId`, `useChat`, `useProjection` and `t`, and
   the plugin already owns an entry there. The manager renders portals only and
   adds no visible dock content. Rejected: one `assistant-actions` entry per
   message (mounted only for the closing message and positioned below the
   answer), a `turnTail` entry (per Turn, not per message), and a second
   `SpeechDock` responsibility (mixing player and overlay concerns).

3. **Row identity from the DOM, content from the snapshot.** The manager keys
   each row by `data-chat-node-key`, skips `data-chat-group-part="reasoning"`,
   skips `hidden` rows and measures only newly attached rows. Text, model,
   status and durable id come from `chat-text.replyRows(snapshot, fallback)`,
   which joins the same text blocks the existing speak action speaks.
   Rejected: scraping text from the DOM (loses Markdown-to-prose handling and
   breaks on class changes) and matching by `messageId` alone (intermediate rows
   do not expose it in the DOM).

4. **A reply-row projection in `chat-text.ts`.** One scan yields a map from node
   key to `{status, messageId, text, model}`. A separate pure helper
   (`finishedVisibly`) decides which rows just finished, given the previous
   status map and a visibility predicate. Both are unit tested without a
   browser. Rejected: reusing `speechQueue` directly (deduplicates by message id
   and loses the row key) and reacting to every block change (stream-driven
   churn for a decision that only depends on status).

5. **CSS owns hover and focus; React owns the flash.** The button is always in
   the DOM with `opacity: 0`; the wrapper's `:hover` and `:focus-within` set
   `opacity: 1`, so the 28×28 hit area and the Tab stop survive the hidden
   state, and a `data-flash` flag forces visibility for two seconds. Rejected:
   `display: none` (not hoverable, not focusable, no transition),
   JS-tracked hover (duplicated state with no benefit), and a permanently faint
   icon (visual noise in every answer).

6. **Flash only on an observed finish of a visible row.** The manager remembers
   each row's last status. Only a `running` → `settled`/`interrupted` transition
   with a durable id, a mounted row and an intersection with the transcript
   viewport flashes. A row first seen already settled (history, a newly loaded
   session, an expanded folded process) never flashes. Rejected: flashing every
   newly rendered button (a storm on session load) and postponing the flash
   until the row scrolls into view (a delayed signal with no completion context).

7. **Anchoring without geometry work.** The manager adds a scoped
   `position: relative` class to the row and prepends an absolutely positioned
   container (top aligned with the first line, slightly left of the text start).
   The container follows scrolling, resizes, and row moves for free. Rejected:
   absolute coordinates against the flow container (needs scroll and resize
   observers and jitters during collapse animations) and a reserved left gutter
   (shifts every answer and overrides DSH layout).

8. **A relevance-filtered observer with coalesced scans.** One
   `MutationObserver` on `document.body` watches child-list changes and
   `hidden` toggles; the callback keeps only mutations that add, remove or hide
   a Chat row and schedules a single scan per animation frame. Rows already
   mounted are not re-measured; a row that disappeared is unmounted. Rejected:
   a periodic rescan (wasted work), observing `characterData` (fires for every
   streamed token), and per-row `ResizeObserver`s (do not observe ancestor
   hiding).

9. **Remove the compact header entry.** `SpeakStartAction`, its slot entry, the
   `compact` branch of `SpeakAction` and the `ru-tts-start*`/`ru-tts-processRow`
   styles go away; the action strip keeps its speak button. The injected
   `synthesize` verb that only the compact entry carried is dropped. Rejected:
   keeping both entries (duplicate discovery points, one still misanchored).

10. **Keyboard and touch.** The button keeps its Tab stop and shows on
    `:focus-within`; on `@media (hover: none)` it stays visible because there is
    no pointer to reveal it. Rejected: hiding it from the tab order (removes the
    only keyboard path for intermediate answers).

## Risks / Trade-offs

- **DSH DOM or attribute drift** → the manager finds no rows and renders
  nothing; the action strip still works, and the failure is silent. Row lookup
  is isolated in one function with the attribute names in one place.
- **React replaces the row's children** on grouping or folding → the injected
  container is re-attached on the next relevant mutation; it is absolutely
  positioned and cannot affect layout.
- **The same node renders in two group parts** → only the `response` row is
  considered; the reasoning row is skipped by its group part.
- **The snapshot holds duplicate nodes for one durable message** → rows are
  keyed by node key, so each visible row is independent; the queue still
  deduplicates by message id.
- **Flash timers leak or double-fire** → one timer per node key, replaced on a
  new flash and cleared on unmount and on session switch.
- **Observer churn during streaming** → mutations that cannot contain a row are
  ignored and scans are coalesced into one animation frame; mounted rows are not
  re-measured.
- **A very short answer settles before its row is mounted** → no flash, but
  hover and focus still expose the button; the flash is a hint, not a control.
- **`opacity: 0` still hit-tests and takes Tab** → intended: the hit area is
  the reveal trigger and the focus target. The visible button covers at most a
  couple of first-line glyphs for two seconds.
- **StrictMode double effects** → the observer, timers and injected containers
  are torn down and recreated with no residue.

## Migration Plan

The change is client-only and has no persisted state. Reverting the commit
restores the previous entry. Existing sessions need no migration.

## Open Questions

- Whether DSH will expose a message-start slot in a later release; the overlay
  layer should then be replaced by a registration, keeping the same button
  component.
