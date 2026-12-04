# Streaming playback of speech

## Why

A long reply is synthesized into a complete WAV before the first sound: the
Host waits for the sidecar's terminal answer, so a 353-second reply stays silent
until the whole file exists. The sidecar already emits PCM16 frames as the
engine produces them (`synthesize` with `stream: true`), but the Host buffers
them into one result and the browser never sees a partial file.

## What Changes

- **Host streaming client.** `ServiceClient` delivers `audio` frames to a
  per-request consumer while the synthesis runs, instead of collecting them
  until the terminal answer.
- **Streaming route.** `POST /api/ru-tts/stream` accepts the synthesis body plus
  `save`, writes a chunked `audio/L16` response and forwards raw PCM16 frames as
  they arrive, with the sample rate in a header before the first byte.
- **Progressive playback.** The speak entry starts playback from the first
  frames through WebAudio, then hands the completed audio to the inline player
  for seeking and replay.
- **History.** The assembled WAV is persisted once, at completion, through the
  existing speech-history path; a cancelled or failed stream persists nothing.
- The WAV route stays for the fallback path and for callers that need one file.

## Impact

- Specs: `local-engine-synthesis` (new streaming route requirement),
  `speech-ui` (speak entry and inline player gain progressive playback).
- Code: `src/service.ts`, `src/index.ts`, `src/client/api.ts`,
  `src/client/SpeakAction.tsx`, a new streaming player hook, `src/client/locales.ts`.
- No service protocol change: the sidecar already speaks `stream: true`.
