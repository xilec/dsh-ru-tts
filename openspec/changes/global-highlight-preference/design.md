## Context

`SpeechSessionStore` holds one `state.highlight` latch for the browser half.
`play()` currently sets `highlight: continuing ? this.state.highlight : false`,
so auto-advance and `previous`/`next` clear the paint. `player-prefs.ts` already
owns browser-local playback tastes (`rate`, `volume`) in an external store
backed by best-effort `localStorage`. `document-prefs.ts` uses the same pattern
for the document voice.

## Goals / Non-Goals

**Goals:**
- One persistent personal preference that shows the highlight whenever the
  speech dock has an active take.
- Keep the existing paint, alignment and first-word fallback untouched.

**Non-Goals:**
- Host settings, protocol or API changes.
- Per-session or per-take highlight overrides.
- Automatic scrolling when playback starts or advances.

## Decisions

1. **Add `highlight` to `player-prefs.ts` with key `ru-tts.highlight`** (default
   `false`, exposed through `readPlayerPrefs` and `setHighlightPref` to the
   session store, and read as `usePlayerPrefs().highlight` by the dock). The
   dock's toggle writes only through `SpeechSessionStore.setHighlight`, so there
   is one write seam. Rationale: highlight is playback taste like rate and
   volume; the external-store + best-effort `localStorage` seam already exists
   and requires no Host settings schema or Web API.
   - Rejected: Host `TtsSettings` field — would mix UI taste with engine
     configuration, add schema/API/validation work and still be per-profile
     rather than per-browser.
   - Rejected: per-DSH-session map — forces the user to re-enable the highlight
     in every session.
2. **Separate persisted preference from effective paint latch.**
   `SpeechSessionState.highlight` stays the effective latch (active take +
   capable browser + no take error), while `player-prefs.highlight` is the
   durable choice. `play()` seeds the latch from the preference on every take
   start; `setHighlight(on)` updates the latch and painter and persists the
   preference. The dock reads the preference directly for its pressed state, so
   an error clearing the paint cannot make the button disagree with the choice.
   `closeAll()`, `syncSession()` and take errors clear only the paint/latch.
   - Rejected: making `state.highlight` itself the persisted value — a single
     network error or dock close would overwrite the user's choice.
3. **No automatic scroll on take start.** `scrollToCurrent()` remains an
   explicit press action in `SpeechDock.toggleHighlight`; auto-advancing
   through a queue must not yank the viewport.

## Risks / Trade-offs

- [Always-on paint can distract while reading a paused or finished answer,
  because the first-word fallback keeps one word painted] → Accepted for now
  at the user's request; adjust the fallback in a later change if it interferes.
- [Blocked `localStorage` (private mode)] → Preference works in memory for the
  page lifetime, matching rate and volume behaviour.
- [Browser without `CSS.highlights` / `Highlight`] → `supportsHighlight()` is
  false, so no paint and the dock button keeps its scroll behaviour.

## Migration Plan

No stored data migration. Existing profiles have no `ru-tts.highlight` key
and keep the default off behaviour until the toggle is pressed once.

## Open Questions

- None; further paint adjustments are deferred until the user reports friction.
