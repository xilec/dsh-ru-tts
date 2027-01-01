## MODIFIED Requirements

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

