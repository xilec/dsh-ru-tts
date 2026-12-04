# Tasks — streaming playback

## 1. Host plumbing

- [x] 1.1 Extend `ServiceClient` with a per-request `onFrame` hook: `audio`
      frames reach the consumer while the synthesis runs, the terminal `done`
      resolves with the duration, and a failure still rejects.
- [x] 1.2 Add a cancel path for a streaming request that does not wait for the
      engine (disconnect, abort, timeout) and stops the frame forwarding.

## 2. Streaming route

- [x] 2.1 Register `POST /api/ru-tts/stream`: validate the body, write the
      `audio/l16` headers with the sample rate on the first frame, forward
      frames as they arrive and end the response when the synthesis completes.
- [x] 2.2 Persist the assembled WAV into the speech history at completion when
      `save` is set; persist nothing on failure, cancellation or disconnect.
- [x] 2.3 Map a failure before the first frame onto the existing error codes and
      statuses; terminate the body after the first frame.
- [x] 2.4 Cover the streaming client against a stub sidecar (frames before the
      terminal marker, mid-stream failure, abort cancelling the engine) and the
      route with a gated e2e (audio before completion, abort persists nothing).

## 3. Browser playback

- [x] 3.1 Add the streaming call to `src/client/api.ts` (AbortSignal, pcm
      stream reader, format headers).
- [x] 3.2 Write `src/client/stream-player.ts`: decode Int16 blocks, schedule
      them gaplessly through WebAudio, accumulate the PCM, expose progress and
      pause/resume.
- [x] 3.3 Switch the speak entry to the streaming path with the WAV route as the
      fallback, and hand the completed audio to the inline player.
- [x] 3.4 Reuse the existing play/pause/synthesize copy for the streaming
      states instead of adding new strings.

## 4. Verification and docs

- [x] 4.1 Extend the e2e suite: a long reply starts playing before the synthesis
      finishes (measured by first-audio time versus total time) and keeps the
      full audio for seeking.
- [x] 4.2 Update README and CHANGELOG for progressive playback.
- [x] 4.3 Run `just lint`, `just test`, `just validate` and `just e2e`.
