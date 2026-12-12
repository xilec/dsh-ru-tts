# document-reading Specification

## Purpose

Read-aloud for plain-text and Markdown files opened in DSH's file viewer: the
two entries that start it, the text it speaks, the document player docked at the
bottom of the right Sidebar, and the clearance that keeps the end of a long
document visible under that player.

## ADDED Requirements

### Requirement: Read-aloud entries for documents

The browser half MUST offer read-aloud for a file whose lowercased suffix is
`.txt` or `.md` and MUST NOT offer it for any other file. It MUST contribute two
entries:

- a read-aloud control over the open preview's content, inset from its top-left
  corner, taking no layout space, invisible until the preview is hovered or the
  control holds keyboard focus and visible while its document is the active
  take;
- a "Read aloud" action in the `file` context menu, shown both for the open
  preview's path and for a file row in the sidebar tree.

Activating an entry while its document is the active take MUST stop that take.
Activating it otherwise MUST start a take for that file, unless the file is
open in a floating pane: a take MUST NOT start while no right Sidebar panel can
host its player, because the player is the take's only surface. A context-menu
activation for a file that is not open MUST open the file in the right Sidebar
and start the take there.

#### Scenario: A Markdown preview offers the control

- **WHEN** a `.md` file is open in the right Sidebar
- **THEN** the corner control is mounted in its content area and the `file`
  context menu lists "Read aloud"

#### Scenario: Other preview types offer nothing

- **WHEN** a `.pdf`, an image or a file with any suffix other than `.txt`/`.md`
  is open
- **THEN** no corner control is mounted and the context menu lists no read-aloud
  action

#### Scenario: A tree row opens the preview and reads

- **WHEN** the user picks "Read aloud" on a `.txt` row of the sidebar tree whose
  preview is not open
- **THEN** the file opens in the right Sidebar and the take starts

#### Scenario: The control stops a running take

- **WHEN** the active take belongs to the document whose control is activated
- **THEN** playback stops and no new synthesis request is made

#### Scenario: Hover and focus reveal the control

- **WHEN** the pointer enters the preview content, or the control receives
  keyboard focus
- **THEN** the control becomes visible; leaving both hides it again unless its
  document is the active take

### Requirement: Reading starts from the selection

Starting a take for an open preview MUST speak the current non-collapsed
selection when that selection lies inside the preview's content, and MUST
otherwise speak from the start of the document. A selection outside the preview
MUST be ignored. A whole `.md` document MUST be sent as Markdown, so the Host
reduces it to its spoken content; a whole `.txt` document MUST be sent as plain
text; selection text MUST always be sent as plain text.

#### Scenario: The selection is read alone

- **WHEN** a paragraph is selected inside the open document and the take starts
- **THEN** the synthesis request carries only that paragraph

#### Scenario: A collapsed selection reads the document

- **WHEN** the selection is collapsed or empty
- **THEN** the take starts at the beginning of the document

#### Scenario: A selection elsewhere is ignored

- **WHEN** text is selected in the transcript and the document take starts
- **THEN** the whole document is read, not the transcript selection

#### Scenario: A text file keeps its markup characters

- **WHEN** a `.txt` document contains `#` or `**` and is read whole
- **THEN** the request declares plain text and the sidecar receives those
  characters unchanged

#### Scenario: A Markdown file is reduced by the Host

- **WHEN** a whole `.md` document is read
- **THEN** the request carries the file's Markdown and the Host strips its
  presentation markup before synthesis

### Requirement: Document text comes from the workspace

The browser half MUST read a whole document through DSH's Session-scoped
workspace-file reader, page by page, joining the pages in file order with their
line breaks preserved. It MUST stop at the document character budget and MUST
report in the player that the rest was not queued. A read failure MUST fail the
take with a localized, coded failure line. The plugin MUST NOT add a Host route
that reads document files.

#### Scenario: Pages are joined in order

- **WHEN** a document spans several read pages
- **THEN** the spoken text is the pages' text in file order with no page marker
  inserted

#### Scenario: An oversized document is truncated at the budget

- **WHEN** a document is longer than the document character budget
- **THEN** the take speaks the budget and the player reports that the file was
  longer

#### Scenario: A read failure is reported

- **WHEN** the workspace-file read fails, for example because the file was
  deleted
- **THEN** the player shows the mapped failure line and no synthesis request is
  made

### Requirement: Document player

The browser half MUST render one document player as an overlay anchored to the
bottom edge of the right Sidebar, spanning the Sidebar's full width including a
split layout, while a document take exists. The player MUST show the document
title (its base name, with the full path in the tooltip), the playback status,
play/pause, stop, a seekable progress bar carrying the received-audio band, a
voice selector, the shared speed and volume controls, and a close control.

Starting a document take MUST pause an assistant take, and starting an assistant
take MUST pause a document take; a second document take MUST replace the first.
A stop MUST end playback and leave the player open at the start of the text; a
close MUST stop the take and remove the player. Closing the right Sidebar or
losing the document MUST stop the take. Failures MUST reuse the existing stable
codes and localized copy.

#### Scenario: The player spans the Sidebar bottom

- **WHEN** a take starts while the right Sidebar has two panes
- **THEN** one player appears at the Sidebar's bottom edge, as wide as the Sidebar

#### Scenario: Stop leaves the player open

- **WHEN** the user stops a running take
- **THEN** audio ends, the progress returns to the start, and the player remains

#### Scenario: Close removes the player

- **WHEN** the user closes the player
- **THEN** audio ends and the player disappears

#### Scenario: One take at a time

- **WHEN** a document take starts while an assistant answer is playing
- **THEN** the answer pauses and only the document is audible

#### Scenario: A second document replaces the first

- **WHEN** a take starts for another document
- **THEN** the first one stops and the player shows the new document

#### Scenario: Closing the Sidebar stops the turn

- **WHEN** the right Sidebar closes during a document take
- **THEN** playback stops and no audio continues without a player surface

### Requirement: The document end stays visible

While the player is open, the browser half MUST reserve the player's height at
the bottom of the right Sidebar, so the content of every pane ends above the
player. The reservation MUST be removed when the player closes or the Sidebar
closes. Scrolling a document to its end MUST leave its last line above the
player.

#### Scenario: Scrolled to the end, the last line is visible

- **WHEN** a long document is scrolled to its end while the player is open
- **THEN** the last line is rendered above the player and not covered by it

#### Scenario: Closing the player restores the height

- **WHEN** the player closes
- **THEN** the Sidebar content occupies the full height below its tab strip

### Requirement: Voice and speed controls

The player MUST list the selected engine's voices and MUST apply the selected
voice to a new take. Choosing another voice while a take runs MUST stop that take
and start the same spoken text again from its beginning with the new voice. The
speed control MUST change playback rate without resynthesis and MUST preserve
pitch, sharing the saved speed with the assistant player. The chosen document
voice MUST be remembered in browser storage and MUST be used by later document
reads while the engine still offers it.

#### Scenario: The voice applies to a new take

- **WHEN** the selection of a voice is changed while no take runs and the
  document is started
- **THEN** the request names that voice

#### Scenario: A voice change mid-take restarts the text

- **WHEN** the voice is changed during playback
- **THEN** the take stops, a new request with the new voice starts, and playback
  resumes from the beginning of the spoken text; a take that was paused stays
  paused across the restart

#### Scenario: Speed changes without a new request

- **WHEN** the speed control changes during playback
- **THEN** the rate changes immediately, the pitch is preserved and no synthesis
  request is made
