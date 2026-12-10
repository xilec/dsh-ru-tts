# Refresh readiness after an engine switch

## Why

Switching a profile from GigaEdge to TeraTTSv2 and downloading the TeraTTSv2
bundle leaves the configuration card in its old state: the readiness banner
still reports "the teratts model bundle is not installed" and an audition with
the saved GigaEdge voice fails with `voice-unknown`, which the card renders as
"This text could not be spoken as-is."

Two defects combine:

- The card re-reads the bundle download status once the task settles, but never
  re-reads the engine status mirror. The banner, the engine voices and the
  not-ready detail keep describing the profile before the download.
- The audition sends the saved map voice as an explicit request voice. The Host
  forwards an explicit request voice verbatim, so a saved voice the selected
  engine does not offer becomes `voice-unknown` instead of the fallback the
  voice picker already promises.

## What Changes

- After a bundle or accent download task leaves the running state, the card
  re-reads `GET /api/ru-tts/status`, so the banner, the voices and the detail
  describe the installed bundle without a page reload.
- The audition asks for the effective voice of the selected engine: the saved
  voice when the installed bundle offers it, otherwise the engine default and
  then the bundle's first voice. With no known voices it omits the request
  voice and the Host applies the same fallback chain.
- The offered-voice fallback moves into one shared helper used by the Host
  status view, the voice resolution and the audition, so all three answer
  "which voice is effective" the same way.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `speech-ui`: a settled download refreshes the status mirror; the audition
  follows the effective voice instead of failing on a foreign saved voice.

## Impact

- `src/client/BundleConfigCard.tsx`, `src/model-voice-map.ts`, `src/tts.ts`.
- Tests: a model-voice-map unit case for the shared fallback, a GUI suite case
  for the post-download banner, one for the engine switch retargeting and one
  for the audition with a foreign voice.
- No route, protocol or settings shape changes.
