# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions
follow [SemVer](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Encoded playback: `POST /api/ru-tts/stream-opus` streams Opus/WebM through ffmpeg, and a session speech dock plays it with pitch-preserving speed, buffered seeking, volume and mute.
- A reading block in the configuration card with a voice picker from the bundle voices and code-block, English and table modes.
- Streaming playback: the speak action plays raw PCM16 frames through WebAudio while the engine is still synthesizing; `POST /api/ru-tts/stream` forwards them with `audio/l16` headers and cancels on disconnect.
