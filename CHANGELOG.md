# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions
follow [SemVer](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Prebuilt release archives: the plugin half, a GNU/Linux sidecar (glibc 2.30 or newer) and a Windows sidecar (preview), built by `just dist` so a release installs without Nix or a Rust toolchain.
- Read-aloud for documents: a `.md` or `.txt` file opened in the right Sidebar reads aloud from a corner control over the preview or from the `file` context menu, a selection is read alone, and a player card pinned to the Sidebar's bottom edge carries the title, transport, progress, voice, speed and volume while the Sidebar reserves its height so the document's end stays visible. Plain-text requests now tell the Host their markup form and budget (`format`, `budget`), and the encoded-route cache is keyed by both.
- Latched current-word highlight in the speech dock: the toggle paints the word being spoken through the CSS Custom Highlight API while the answer plays, follows pauses and seeks, and scrolls to the painted word (the first word when no word is current; the answer row when a selected word cannot be painted). Word timings arrive from the sidecar with the audio and are cached with the take, so a replay highlights without synthesizing again; a browser without the API still scrolls to the answer, without an outline.

### Changed

- The dock's jump button is now the highlight toggle, with "Highlight current word" and "Stop highlighting" hints; where CSS Custom Highlight is unavailable the toggle only scrolls to the answer.
- Word timings stream to the browser while a reply is still being synthesized: the early chunks use short warm-up budgets that grow toward the full request budget, each finished chunk publishes its cumulative timings as an NDJSON line on `POST /api/ru-tts/word-timings`, and the highlight follows the take as the words arrive. While the timings are incomplete, a position past the last arrived word holds that word instead of returning to the first one.
- Updated the Rust sidecar to the RuVox revision `7b9ad99`: reads LaTeX math delimiters and caret powers, drops unreadable quotes instead of reading them, and aligns math recognition with narration.

### Fixed

- The current-word highlight keeps painting after a table or code block that speech preparation replaces with a short note, instead of stopping at the block for the rest of the answer.
- The speech dock's highlight toggle marks the current word, or the first word before playback, after the last word and while timings are missing, and no longer outlines the read button. An answer whose alignment is rejected or exceeds the alignment budget stays unpainted while a word is selected.
- On Windows the sidecar finds `ffmpeg.exe` on `PATH`, and the plugin looks for a sidecar installed as `<plugin>/bin/dsh-ru-tts-service.exe`; streamed playback and such an install need no explicit paths.

## [0.2.0] - 2026-12-12

### Added

- GigaEdge as the default engine alongside TeraTTSv2: an `engine` setting selects the sidecar, each engine has its own bundle source and destination (`gigaedge-models-v1`, `teratts-models-v1`), and the configuration card leads with an engine selector, GigaEdge voice labels and an engine-aware bundle section.
- Engine-aware voice resolution: a requested voice is used verbatim, a saved voice only when the selected bundle offers it, then the engine default (`voice_2` or `ru_m5`), then the first bundle voice.
- The configuration card installs what the engine needs: the model bundle of the selected engine and, for TeraTTSv2, the optional RUAccent accentuation component (`int8` ~138 MiB or `fp32` ~478 MiB). A download reports its phase and progress, resumes from the bytes already on disk after a cancel, and reloads the engine so the new voices appear; an already verified installation is a no-op.

### Changed

- Cached takes are keyed by engine, so switching engines never replays the other one's audio; the cache schema version was bumped.
- An upgraded profile starts on GigaEdge and asks to download its bundle (~220 MiB); a stored TeraTTSv2 voice falls back to `voice_2`, and an explicit TeraTTSv2 bundle path answers a typed bundle error naming it. Select TeraTTSv2 to keep the previous setup. GigaEdge narrates Latin text instead of reading English natively.
- The speak entry is now a flat button over the start of every visible answer, including intermediate replies between steps. It reveals itself for two seconds when an answer stops streaming, stays out of the way until hovered or focused, and the compact turn-header icon is gone.
- Updated the Rust sidecar to the RuVox revision `6adc39a`: year words keep their punctuation, leftover slashes, equals signs and hex hashes are spoken, and the GigaEdge chunk-termination and steady-tempo fixes are included.

### Fixed

- A finished bundle or accent download re-reads the engine status, so the configuration card stops reporting the bundle as missing and the voice list matches the installed engine without a page reload.
- The audition speaks with the selected engine's effective voice: a saved voice the engine does not offer (for example `voice_2` after switching to TeraTTSv2) falls back instead of failing with `voice-unknown`.
- The speech dock stays visible while a pending question (or an approval) replaces the composer: the player moves above the takeover card and returns above the input card when it closes, without restarting the take.
- The configuration card controls, voice list, dictionary rows and model picker line up, the audition, session dock and chat playback share one speed and volume, and the buffering spinner keeps its slot so the transport never jumps.

## [0.1.0] - 2026-12-04

### Added

- Encoded playback: `POST /api/ru-tts/stream-opus` streams Opus/WebM through ffmpeg, and a session speech dock plays it with pitch-preserving speed, buffered seeking, volume and mute.
- A reading block in the configuration card with a voice picker from the bundle voices and code-block, English and table modes.
- Streaming playback: the speak action plays raw PCM16 frames through WebAudio while the engine is still synthesizing; `POST /api/ru-tts/stream` forwards them with `audio/l16` headers and cancels on disconnect.
- Per-model voice and reading settings with a model catalog picker, plus a pronunciation dictionary passed to the RuVox normalization pipeline.
- A bounded disk cache for encoded takes with in-flight deduplication, a 30-day/500 MiB retention policy and a dedicated settings block.
