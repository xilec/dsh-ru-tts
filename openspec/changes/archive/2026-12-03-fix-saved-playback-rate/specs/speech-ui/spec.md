## ADDED Requirements

### Requirement: Saved speed applies to a fresh take

The saved playback speed MUST be in effect from the first audible frame of every new take, including the first take after a page reload. The player MUST preserve that speed when it attaches the media source, and a later speed change MUST still take effect immediately.

#### Scenario: First take after reload uses the saved speed

- **WHEN** the operator saved 1.5x earlier and starts a new answer after reloading the page
- **THEN** the answer advances at 1.5x from its first frame without touching the speed control
