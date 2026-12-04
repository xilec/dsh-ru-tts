# dsh-ru-tts — conventions & invariants

Single source of truth for the project's hard rules and cross-cutting
invariants. **Pulled on demand, not pinned in always-on context:** the OpenSpec
skills read this while generating / implementing, the `dsh-ru-tts-reviewer`
reads it while reviewing, `AGENTS.md` and `openspec/config.yaml` point here.
Don't restate these rules elsewhere — link to this file.

Craft rules (layout, test quality, duplication, idiom, correctness) live in
[code-quality.md](./code-quality.md).

## Language

- Code (identifiers, comments, commit messages) is in English.
- User-facing strings (UI, notifications, tool output) are in English.
- Dev-facing repo docs are in English.
- Russian appears only where the product itself speaks Russian (model voices,
  sample text); it is not a documentation or UI language.
- No emoji in code, docs or commit messages.
- Commit format: `<type>(<module>): <short desc>`, type ∈ {feat, fix, chore,
  refactor, docs, test, build}. No AI-assistant attribution
  ("Co-Authored-By", "Generated with", etc.) — ever, in any GitHub text.

## Toolchain

- All commands run via `nix develop -c "..."` (or `just <recipe>` inside the
  shell) — cargo, node/npm and just exist only inside the dev shell
  (`nix/devshell.nix`).
- Package manager: npm (the plugin half ships a `package-lock.json`; CI uses
  `npm ci`).
- Pre-commit hooks run via lefthook (`lefthook.yml`): fmt + typecheck on
  commit; clippy and both test suites on push. Commit and push from inside
  `nix develop` so the hooks find the toolchain.

## Architecture boundaries

- **Plugin ↔ service** is the newline-delimited JSON protocol on stdio
  (`service/src/protocol.rs`). It is the only seam: no HTTP server inside the
  service, no engine calls from Node, no shared files other than the model
  bundle and recordings.
- **The service is a thin shell around the engine.** TeraTTSv2 inference and
  text normalization live in the RuVox crates (`teratts`, `tts-contract`,
  `tts-normalize`), consumed as pinned git dependencies. Engine fixes go to the
  RuVox repository; this repository bumps the revision. Copying engine or
  normalization code here is a violation, not a shortcut.
- **Browser half** talks only to the plugin's Web routes; state flows through
  Cordis slots/services, never through direct service access.
- **Model bundle** is verified (manifest + per-file size/sha256) before any
  ONNX session opens, mirroring the RuVox loader.

## Licensing (load-bearing)

- The repository is **GPL-3.0-only**. Every dependency must be
  GPL-compatible; `cargo deny` and the license whitelist gate that.
- The model weights are Open RAIL-M with a commercial attribution condition:
  public product descriptions must credit "Text-to-speech powered by TeraTTSv2
  by TeraSpace", and `LICENSE`/`LICENSE-OPENRAIL`/`RUACCENT_NOTICE.txt` ship
  with any redistributed bundle.
- Upstream `the original cloud TTS plugin` is MIT; its notice stays in
  `THIRD_PARTY_NOTICES.md` even though this fork is GPL.

## Plugin (TypeScript / React)

- `strict: true`, `verbatimModuleSyntax`, no `any` — use `unknown` narrowing.
- Function components only; no `React.FC`; hooks-first.
- The browser bundle is a lazy-CJS factory built by `tsdown`; platform modules
  (`react`, `@deepseek-ai/cordis`, …) stay external, everything else inlines.
  Cross-plugin collaboration goes through Cordis services and `import type`.
- Settings are Schemastery `Config` fields with `.volatile()`; secrets, if any
  return, go through the credentials service, never into a config file.

## Rust (service)

- Edition 2024 (MSRV 1.85).
- `serde` for the wire format, `thiserror` for domain errors, `tracing` for
  logging — **stderr only**, stdout carries protocol lines.
- No `unwrap` in production paths — `?` + typed errors. `expect()` only for
  unreachable states, with a message explaining why.
- A new protocol method or error code updates `service/README.md` and the
  corresponding spec in the same change.

## Testing gates

- `just lint`: `cargo fmt --check`, `cargo clippy -- -D warnings`,
  `tsc --noEmit`.
- `just test`: `node --test` (plugin) and `cargo test` (service).
- Plugin tests never touch the developer's real `~/.dsh`: `tests/setup.mjs`
  points `DSH_HOME` at a temporary profile before the suites run.
- Text normalization behavior is covered by RuVox golden fixtures; do not
  duplicate those tests here.

## CI

- Every workflow job declares `timeout-minutes` sized at ~2-3x its worst
  observed duration, so a hung step fails fast with logs instead of idling
  until the 6h GitHub default.

## CHANGELOG

- A change lands in `CHANGELOG.md` under `## [Unreleased]` only when it is
  significant and user-visible. Entry format: Keep-a-Changelog section,
  `**Essence.** explanation`, English, 1-2 lines.
- `CHANGELOG.md` is human-owned: agent edits are additive proposals shown as
  diffs for approval.

> Implemented behavior is defined by the specs under `openspec/specs/` — the
> source of truth; on conflict with other docs, specs win.
