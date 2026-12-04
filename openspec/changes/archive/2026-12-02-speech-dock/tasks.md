## 1. Encoded stream

- [x] 1.1 Add `ffmpeg-headless` to the dev shell and the service wrapper; resolve its path in the service and report it through `describe`
- [x] 1.2 Add `POST /api/ru-tts/stream-opus`: encode PCM frames to Opus/WebM, forward the encoded stream, keep saving the WAV, and clean up the encoder on abort
- [x] 1.3 Type and test the `describe` extension plus the Opus route

## 2. Browser stream player

- [x] 2.1 Replace the WebAudio `StreamPlayer` with an MSE/Opus media player: append chunks with backpressure, end-of-stream duration, seek within the buffered range, rate, volume and mute
- [x] 2.2 Expose played, buffered and received extents; implement the buffer-ahead band and the mute icon behaviour
- [x] 2.3 Keep the inline player on the finished take and remove the obsolete PCM client path

## 3. Session dock and queue

- [x] 3.1 Add the session playback store keyed by session id: queue from the Chat snapshot, active take, per-message cached players, next/previous, on-demand synthesis and forward auto-advance
- [x] 3.2 Register the full-width dock in `conversation.input.dock`; default pinned on playback start, unpin returns the inline player, pinned ignores click-outside
- [x] 3.3 Render the identity row (ordinal, excerpt, jump) and wire `SpeakAction` to the store
- [x] 3.4 Add copy, styles and unit tests for queue selection and pin state

## 4. Reading preferences

- [x] 4.1 Add `voice`, `codeBlockMode`, `englishReading` and `tableMode` to the plugin schema and pass them to the service protocol
- [x] 4.2 Apply code-block and English modes to the normalization pipeline; preprocess Markdown tables in the Host for full/announce/skip
- [x] 4.3 Render the reading block before the audition on the configuration card, with voice moved into it, and add locale copy
- [x] 4.4 Cover the modes with service/unit tests and the card with GUI checks

## 5. Verification

- [x] 5.1 Browser e2e: Opus stream MSE playback, pitch-preserving rate state, buffered seek, buffer band, mute, dock persistence, queue next/prev and jump
- [x] 5.2 Update the OpenSpec delta and archive the change
- [x] 5.3 Update README, CHANGELOG, CONTEXT and service README
- [x] 5.4 Run build, test, lint, validate, profile e2e and GUI e2e; open the PR
