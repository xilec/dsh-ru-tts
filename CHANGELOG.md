# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions
follow [SemVer](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Streaming playback: the speak action plays raw PCM16 frames through WebAudio while the engine is still synthesizing; `POST /api/ru-tts/stream` forwards them with `audio/l16` headers and cancels on disconnect.
