# dsh-ru-tts — task runner. Recipes assume the dev shell: run `nix develop`
# first, or one-shot from outside as `nix develop -c just <recipe>`.

# List available recipes
default:
	@just --list

# Install plugin dependencies from the lockfile
install:
	npm ci

# Build the plugin halves (tsc → lib/node, tsdown → lib/client.js)
build:
	npm run build

# Rebuild the browser bundle on every change (the DSH client HMR receiver
# picks it up without a page reload while the profile is running)
watch:
	npx tsdown --watch

# Run the sidecar by hand against a bundle (protocol smoke test on stdin)
service-run:
	cargo run --manifest-path service/Cargo.toml

# All tests
test: test-plugin test-service

test-plugin:
	npm test
	node --test tests/e2e/voice-map.test.mjs

test-service:
	cargo test --manifest-path service/Cargo.toml

# Model voice map end-to-end with a stub sidecar (no engine or browser).
e2e-voice-map: build
	node --test tests/e2e/voice-map.test.mjs
# Build the sidecar binary for local runs and scripts/live-e2e.mjs
# Release is the path the client prefers and what a profile runs.
service-build:
	cargo build --release --manifest-path service/Cargo.toml

# Debug build for quick protocol iteration.
service-build-debug:
	cargo build --manifest-path service/Cargo.toml

# Real engine end-to-end: built service + installed bundle → tmp/live-e2e.wav
# Defaults to GigaEdge; DSH_RU_TTS_ENGINE=teratts runs the TeraTTSv2 bundle.
live-e2e: build service-build
	node scripts/live-e2e.mjs

# End-to-end protocol test against a real bundle; needs TERATTS_BUNDLE and
# ORT_DYLIB_PATH, and skips when either is unset
service-e2e:
	cargo test --manifest-path service/Cargo.toml --test engine -- --nocapture

# Profile-level end-to-end: throwaway DSH home, scripted model, real engine.
# Needs DSH_RU_TTS_SERVICE and a bundle (TERATTS_BUNDLE or GIGAEDGE_BUNDLE);
# audio suites skip without them. Select the engine with DSH_RU_TTS_ENGINE (required
# with the shared DSH_RU_TTS_BUNDLE when it holds a GigaEdge bundle) and
# use a launcher without the nix home-seeding wrapper: DSH_REAL=dsh-real.
e2e:
	DSH_REAL=${DSH_REAL:-dsh-real} node --test --test-concurrency=1 tests/e2e/*.test.mjs

# Streaming route end-to-end with the stub sidecar (no engine or ffmpeg needed)
e2e-stream: build
	node --test tests/e2e/stream.test.mjs

# Opus route end-to-end with a stub sidecar and ffmpeg from the dev shell
# (WebM header, progressive bytes, abort cleanup, no persistence).
e2e-opus: build
	node --test tests/e2e/opus.test.mjs

# Speech dock end-to-end: queue, navigation, buffered seek, rate and mute.
e2e-dock: build
	node --test tests/e2e/dock.test.mjs

# Both suites added with the Opus dock change.
e2e-s3: e2e-opus e2e-dock

# Audio cache end-to-end with a stub sidecar and ffmpeg: hit without the
# sidecar, one synthesis for concurrent requests, clear and no extra files.
e2e-cache: build
	node --test tests/e2e/cache.test.mjs

# Browser end-to-end: headless Chromium drives the speak button, the player,
# the streaming pipeline and the settings card against the real engine. Skips

# without a browser or engine.
e2e-gui:
	DSH_REAL=${DSH_REAL:-dsh-real} node --test tests/e2e/gui.test.mjs tests/e2e/speech-dock.test.mjs tests/e2e/speak-overlay.test.mjs

# Answer speak overlay end-to-end: headless Chromium, scripted model, no engine.
e2e-overlay: build
	DSH_REAL=${DSH_REAL:-dsh-real} node --test tests/e2e/speak-overlay.test.mjs

# Player while a pending question replaces the composer: headless Chromium,
# scripted model, no engine.
e2e-question: build
	DSH_REAL=${DSH_REAL:-dsh-real} node --test tests/e2e/question-player.test.mjs

# Document read-aloud: the corner control, the player card and the file context
# menu, with the synthesis request stubbed. Headless Chromium, no engine.
e2e-document: build
	DSH_REAL=${DSH_REAL:-dsh-real} node --test tests/e2e/document.test.mjs

# Same suites against the nix-built plugin package instead of this checkout
# (catches a build change that breaks the packaged artefact)
e2e-nix:
	DSH_RU_TTS_PLUGIN=$(nix build .#dsh-ru-tts --no-link --print-out-paths | tail -1) DSH_REAL=${DSH_REAL:-dsh-real} node --test tests/e2e/*.test.mjs

# All static checks
lint: lint-ts lint-rust

lint-ts:
	npm run typecheck

lint-rust:
	cargo fmt --manifest-path service/Cargo.toml -- --check
	cargo clippy --manifest-path service/Cargo.toml --all-targets --no-deps -- -D warnings

# Format the Rust service in place
fmt:
	cargo fmt --manifest-path service/Cargo.toml

# Validate OpenSpec specs (once specs exist)
validate:
	npx --yes @fission-ai/openspec@1.6.0 validate --specs --strict
	npx --yes @fission-ai/openspec@1.6.0 validate --changes --strict

# Draft release notes for the next release into tmp/release-notes-draft.md
release-notes:
	#!/usr/bin/env bash
	set -euo pipefail
	mkdir -p tmp
	git cliff --config cliff.toml --unreleased --output tmp/release-notes-draft.md
	cat tmp/release-notes-draft.md


# Build the release archives into dist/ (needs docker): the plugin half as
# tar.gz and zip, the Linux x86_64 sidecar with libonnxruntime.so, and the
# Windows x86_64 sidecar with onnxruntime.dll
#
#   nix develop -c just dist
#   gh release upload v<version> dist/*
dist:
	bash scripts/package-release.sh
