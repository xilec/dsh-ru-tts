## ADDED Requirements

### Requirement: Highlight control reflects the shared playback preference

The dock's highlight button MUST read and write the same browser-wide
preference as playback rate and volume. While a take is active and the
browser supports CSS Custom Highlight, the button MUST report itself pressed
and the dock MUST expose `data-ru-tts-highlight="on"` whenever that
preference is on, including on the first take opened after a reload or a
session switch. Turning the preference off in the dock MUST persist so that
later takes open unpainted.

#### Scenario: First take after a reload honours the saved preference
- **WHEN** the user enabled the highlight in an earlier session and opens a take after reloading the page
- **THEN** the dock exposes `data-ru-tts-highlight="on"`, the button has `aria-pressed="true"` and the current word is painted

#### Scenario: Turning the preference off in the dock persists
- **WHEN** the user disables the highlight and later starts a take in another session
- **THEN** the dock exposes `data-ru-tts-highlight="off"` and no word is painted

