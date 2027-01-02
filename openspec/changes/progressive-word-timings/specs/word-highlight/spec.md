## MODIFIED Requirements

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
