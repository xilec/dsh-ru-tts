# word-highlight Specification

## Purpose
How the speech dock paints the word being spoken with the CSS Custom Highlight
API: the latched toggle and its observable state, the DOM-free range painter,
the playback-position rule, spoken-to-rendered alignment, teardown, and the
per-take timings side channel with its first-word fallback.
## Requirements
### Requirement: Current-word highlight is a latched toggle

The speech dock MUST replace its jump action with a latched (sticky) toggle
that paints one word of the answer. The latch MUST be a browser-wide playback
preference persisted beside rate and volume, default off. When the preference
is on and the browser supports CSS Custom Highlight, the dock MUST paint the
active take automatically on every take start — including auto-advance,
`previous`/`next`, a new DSH session and a page reload — without another press
and without scrolling the page.

Pressing the toggle while off MUST turn the preference on, paint the current
word and scroll once to the painted word, or to the answer row when nothing is
painted; the painter MUST mark the word under the playback position, or the
first word of the answer when that position selects none (before playback,
past the last word, an unknown position or no timings). The press MUST never
outline or otherwise point at the read button. Pressing it while on MUST turn
the preference off, remove the paint in the same task and MUST NOT pause, seek,
restart, re-synthesize or otherwise change playback. Turning off while nothing
is painted MUST be a silent preference reset. When the latch is on and timings
arrive later, the paint MUST follow them without another press.

The toggle MUST be available in every take state — loading, buffering,
playing, paused, after a seek and after `previous`/`next` — and MUST never act
as a control over the take. Closing the dock, switching DSH sessions or a take
error MUST clear the paint without changing the persisted preference.

#### Scenario: Turning the highlight on paints the current word
- **WHEN** timings are loaded, playback is inside word N and the user presses the toggle while it is off
- **THEN** word N is painted, the toggle reports itself pressed and the preference is stored as on

#### Scenario: Turning the highlight off changes nothing else
- **WHEN** a word is painted and the user presses the toggle again
- **THEN** the paint disappears in the same task, the preference is stored as off, and position, playback state and the active take stay unchanged

#### Scenario: Turning off without a mounted answer
- **WHEN** the answer row is not mounted and the user presses the toggle twice
- **THEN** nothing is painted by the second press and the latch reports off

#### Scenario: The paint follows arriving timings
- **WHEN** the latch is on and the take's timings arrive after the press
- **THEN** the word under the current playback position is painted without another press

#### Scenario: A position without a word marks the first word
- **WHEN** the latch is on before playback, after the last word, with an unknown position or without timings
- **THEN** the first word of the answer is painted

#### Scenario: The toggle works while paused
- **WHEN** the take is paused inside word N and the user turns the highlight on
- **THEN** word N is painted and the take stays paused

#### Scenario: The latch survives continuous playback across takes
- **WHEN** the preference is on and a take auto-advances to the next answer or the user moves with `previous`/`next`
- **THEN** the next take is painted without another press and the page is not scrolled automatically

#### Scenario: The preference survives sessions and reloads
- **WHEN** the preference is on, the dock is closed or the DSH session changes, and playback starts again in another session or after a reload
- **THEN** the new take is painted automatically and the toggle reports itself pressed

#### Scenario: A take error does not clear the preference
- **WHEN** the preference is on and the active take fails
- **THEN** the paint is removed and a later take is painted automatically

### Requirement: Highlight controls are accessible and observable

The toggle MUST expose `aria-pressed` reflecting the latch, MUST be operable
by keyboard activation, and MUST switch its tooltip between
"Highlight current word" and "Stop highlighting". The dock MUST expose
`data-ru-tts-highlight` with the value `off`, `on` or `unavailable` so the
browser suite can observe the state without reading the paint.

#### Scenario: Pressed state is announced

- **WHEN** the latch changes from off to on and back
- **THEN** `aria-pressed` and the tooltip follow the state

#### Scenario: Keyboard activation

- **WHEN** the toggle has keyboard focus and the user presses Enter or Space
- **THEN** the latch changes exactly as with a pointer press

#### Scenario: Unavailable platform is observable

- **WHEN** the browser has no CSS Custom Highlight API
- **THEN** `data-ru-tts-highlight` is `unavailable`, the tooltip explains why and the button scrolls to the answer without an outline

### Requirement: Painting writes no node in the answer

The highlight MUST be painted through the CSS Custom Highlight API: a `Range`
over the rendered text registered under one registry name,
`ru-tts-current-word`, and styled by a `::highlight(ru-tts-current-word)` rule.
Enabling, moving and disabling the highlight MUST NOT add, remove, split or edit
a node, attribute or class inside the answer's rendered text, and MUST NOT
change selection or copy behaviour. While the latch is off, nothing MUST write
to the highlight registry.

#### Scenario: No mutation over the whole on period

- **WHEN** a MutationObserver watches the answer row for the whole time the latch is on, across word changes, seeks and a re-render
- **THEN** it records no mutation caused by the highlight

#### Scenario: Off writes nothing

- **WHEN** the latch is off during playback
- **THEN** the plugin's registry entry does not appear

#### Scenario: A detached range cannot paint

- **WHEN** a re-render detaches the text node the painted range pointed at
- **THEN** the next frame paints the correct word or nothing, never a stale mark

### Requirement: Playback position selects one word

While the latch is on the painter MUST use the media element's `currentTime`
as its only clock and MUST paint the timed word whose `[start, end)` contains
that position. A position in a pause between words MUST resolve to the upcoming
word. A position before the first word's start MUST be treated as not started:
the painter MUST mark the first word of the answer. A position at or after the
last word's end, an unknown position or missing timings MUST select no word and
mark the first word of the answer instead. While the arrived timings are
explicitly incomplete (`complete: false`), a finite non-negative position at or
after the last arrived word's start MUST hold that last arrived word instead of
selecting none, so the paint stays on the last known word until later words
arrive; an unknown or negative position and missing timings still mark the
first word of the answer.
The playback rate MUST NOT affect the result because timings are media seconds.
Pausing MUST keep the painted word; seeking MUST repaint at the new position;
switching takes MUST drop the previous take's paint.

#### Scenario: Within a word

- **WHEN** the position is inside word N's interval
- **THEN** exactly word N is painted

#### Scenario: Between words

- **WHEN** the position falls in the pause after word N and before word N+1
- **THEN** word N+1 is painted

#### Scenario: Past the last word

- **WHEN** the position reaches or passes the last word's end and the timings are complete
- **THEN** the first word of the answer is painted and turning the latch off later finds an empty registry

#### Scenario: Incomplete timings hold the last known word

- **WHEN** the timings arrive with `complete: false` and the position is at or after the last arrived word's start
- **THEN** that last arrived word is painted instead of the first word of the answer

#### Scenario: Seek backwards repaints

- **WHEN** the position is past the last word and the user seeks back inside word N
- **THEN** word N is painted at the new position

#### Scenario: Rate does not shift the paint

- **WHEN** the playback rate changes while a word is painted
- **THEN** the painted word is selected by the same `currentTime` rule

### Requirement: Locating the spoken word in the rendered answer

Once per (answer, DOM generation) the painter MUST build an index over the
rendered assistant row that carries the active message identity, the same
`[data-chat-flow-kind="assistant-step"]` row the speak overlay depends on. The
index MUST skip the plugin's own controls, code-copy controls and duplicates of
the same message that have no layout, MUST insert a separator at block
boundaries and none at inline ones, and MUST map a codepoint offset to a
(text node, offset) pair so a word split across elements is still one range.

The spoken token sequence MUST be rebuilt from the timings' request text and
its codepoint ranges, not from the engine's normalized spelling. It MUST be
aligned to the rendered tokens once per DOM generation and timings revision: case-folded,
punctuation-stripped and monotonic, skipping whole runs that only one side
carries instead of stranding the cursor on them. A spoken token that has no
rendered counterpart MUST be dropped rather than guessed, and while a timed
word is selected, fewer than half of the spoken tokens aligning MUST suppress
the highlight. A position without a selected word still marks the first word of
the answer. A shared-vocabulary pair count above the alignment budget MUST skip
the alignment step for that row and leave it unpainted while a word is selected,
instead of scanning without bound.

#### Scenario: A word split by inline markup is one range

- **WHEN** the answer renders `**cur**rent` as two text nodes and the timings name that word
- **THEN** the painted range covers both fragments as one word

#### Scenario: Block boundaries never fuse words

- **WHEN** the answer renders two adjacent paragraphs
- **THEN** the last word of the first never fuses with the first word of the second during alignment

#### Scenario: A hidden duplicate is ignored

- **WHEN** the same message is rendered twice and only one copy has layout
- **THEN** the index is built over the visible copy

#### Scenario: Omitted rendered blocks do not strand the alignment

- **WHEN** speech preparation replaces a table or a code fence with a short note while the answer still renders the block
- **THEN** the words after the block align and paint again

#### Scenario: Markdown changes never produce a wrong match

- **WHEN** the spoken sequence contains a word the rendered row does not
- **THEN** that spoken token is dropped and no word is painted from a guess

#### Scenario: Too little coverage disables painting

- **WHEN** a timed word is selected and fewer than half of the spoken tokens align with the rendered row
- **THEN** the answer shows no highlight while the latch stays on

#### Scenario: A wordless position still marks the first word

- **WHEN** the position is before the first word, past the last word or unknown and the alignment was rejected
- **THEN** the first word of the answer is painted

#### Scenario: An oversized alignment is skipped

- **WHEN** the shared-vocabulary token counts exceed the alignment budget
- **THEN** nothing is painted while a timed word is selected, and a wordless position still marks the first word

### Requirement: Every exit removes the paint

The highlight MUST be removed through one idempotent `clear()` that deletes the
registry entry; deleting an absent entry MUST be a no-op. Every exit MUST call
it before changing state: turning the latch off, closing the dock, switching
takes with `previous`/`next`, a player error, a session switch, the answer row
being virtualized or unmounted, `pagehide` and client-plugin teardown. A fresh
mount MUST delete the registry entry before anything else, so a hot-reloaded
bundle cannot inherit a paint from the previous instance. The
`requestAnimationFrame` loop MUST stop when the latch turns off, when the take
closes, or when a frame finds the latch off.

#### Scenario: Take switch clears the old paint

- **WHEN** the user moves to the next answer while a word is painted
- **THEN** the registry holds no entry until the new take paints its own word

#### Scenario: Dock close clears

- **WHEN** the user closes the dock while a word is painted
- **THEN** the registry holds no entry for the plugin

#### Scenario: Page hide clears

- **WHEN** the page fires `pagehide` during a take
- **THEN** the registry holds no entry

#### Scenario: A fresh mount starts clean

- **WHEN** the client bundle mounts while the registry already holds a `ru-tts-current-word` entry
- **THEN** that entry is deleted before the first paint decision

#### Scenario: Off stops the loop

- **WHEN** the latch turns off while playing
- **THEN** no further frame writes to the registry

### Requirement: Timings are fetched per take and degrade to the first word

The browser half MUST request the take's word timings when the take starts and
consume the Host's newline-delimited answer incrementally, applying every
partial update (`complete: false`) as it arrives and the final update
(`complete: true`) when it arrives. It MUST keep the latest timings only for
that take and drop them when it closes. While timings are missing — the
synthesis still running, the route answering that none exist, or a cache entry
stored by a build without timings — the toggle MUST mark the first word of the
answer and MUST start following the position as soon as the first update
arrives. While an update is explicitly incomplete, the paint MUST hold the last
arrived word as described above instead of falling back to the first word. A
loader that returns a single timings object without a `complete` field MUST be
treated as complete. A take whose timings are unavailable MUST still mark its
first word while the latch is on. A cached replay MUST highlight exactly like
the first play.

#### Scenario: Partial timings paint progressively

- **WHEN** the Host streams partial timings updates while the synthesis continues
- **THEN** each update refreshes the highlight for the active take before the next chunk arrives

#### Scenario: An interrupted timings stream keeps the last arrived word

- **WHEN** the timings stream ends after partial updates without a final completion
- **THEN** the highlight keeps the last arrived word while the position is past it and does not reset to the first word

#### Scenario: A cached replay highlights

- **WHEN** a take is replayed from the audio cache and its timings are stored
- **THEN** the highlight behaves exactly as during the first play

#### Scenario: Missing timings keep the first word

- **WHEN** the timings route reports that none exist for the take
- **THEN** the toggle marks and scrolls to the first word of the answer

#### Scenario: Timings are dropped with the take

- **WHEN** the user moves to another answer
- **THEN** the previous take's timings are not applied to the new one

#### Scenario: Past the character clamp

- **WHEN** the spoken text was clamped by `maxChars`
- **THEN** words beyond the clamp are not part of the timings and never highlight

