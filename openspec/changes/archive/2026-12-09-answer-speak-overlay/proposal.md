## Why

The speak entry above an answer is a compact speaker that the plugin mounts into
the Turn's process-disclosure header. That header belongs to the folded process
row, not to the answer, so once a Turn folds the icon sits beside the completion
label instead of at the start of the text the user wants read. Intermediate
replies that DeepSeek Harness shows without folding — the sentence before a
question, an explanation between steps — have no speak entry at all.

## What Changes

- Add a flat speak button overlaid at the start of every assistant answer that
  is visible as prose: the closing answer of a Turn and any intermediate
  reply-bearing message, including one before an agent question. Each button
  speaks exactly its own message.
- Show the button for about two seconds when its message stops streaming while
  the message is visible in the transcript, then fade it to fully transparent.
  Re-reveal it while the pointer is over its hit area or it holds keyboard
  focus. Existing history and answers revealed by expanding a folded process do
  not flash.
- Keep the button in the tab order, show it on focus and let Enter or Space
  start the take. Playback, pause and failure states do not keep it visible on
  their own.
- Move the speak action out of the process-disclosure header: remove the compact
  header icon and its mount. The action strip under the closing answer keeps its
  speak button; the overlay is the entry above a long answer and the only entry
  for intermediate answers.
- Anchor the overlay to the message row through the Chat DOM while reading the
  message, its model and its status from the Chat snapshot. No Host, protocol or
  engine change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `speech-ui`: the speak entry requirement drops the process-header icon and a
  new requirement defines the overlay at the start of visible answers, its
  flash, hover and focus visibility, and its playback behavior.

## Impact

- Browser half only: a new overlay manager and button component, a reply-row
  projection in `chat-text.ts`, a pure status-transition helper with unit tests,
  new plugin styles, and the removal of `SpeakStartAction` and its slot entry.
- The `conversation.input.dock` slot gains one session-scoped manager entry; the
  existing dock and action-strip entries are unchanged.
- New browser end-to-end coverage for row placement, the flash, hover and focus
  reveal, the absence of the header icon, and the request body of an
  intermediate answer. The existing GUI suite stops asserting the header icon.
- Generated `lib/` is rebuilt and committed; no new runtime dependency.

## Non-goals

- No change to synthesis, streaming, playback, the session dock, the queue, the
  configuration card or any Host route.
- No settings switch for the overlay: it ships on with the existing speak
  feature.
- No autoplay and no reading of reasoning, tool calls, command rows or context
  rows.
- No redesign of the action strip under the closing answer and no change to the
  turn-process disclosure itself.
