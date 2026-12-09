# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions
follow [SemVer](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- The speak entry is now a flat button over the start of every visible answer, including intermediate replies between steps. It reveals itself for two seconds when an answer stops streaming, stays out of the way until hovered or focused, and the compact turn-header icon is gone.

## [0.1.0] - 2026-12-04

### Added

- Encoded playback: `POST /api/ru-tts/stream-opus` streams Opus/WebM through ffmpeg, and a session speech dock plays it with pitch-preserving speed, buffered seeking, volume and mute.
- A reading block in the configuration card with a voice picker from the bundle voices and code-block, English and table modes.
- Streaming playback: the speak action plays raw PCM16 frames through WebAudio while the engine is still synthesizing; `POST /api/ru-tts/stream` forwards them with `audio/l16` headers and cancels on disconnect.
- Per-model voice and reading settings with a model catalog picker, plus a pronunciation dictionary passed to the RuVox normalization pipeline.
- A bounded disk cache for encoded takes with in-flight deduplication, a 30-day/500 MiB retention policy and a dedicated settings block.
