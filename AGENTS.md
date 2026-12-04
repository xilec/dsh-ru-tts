# dsh-ru-tts — Development Guide

> Language: repository docs, code, comments and commit messages are in
> English ([conventions](ai/rules/conventions.md)).

## Project overview

**dsh-ru-tts** is a DeepSeek Harness plugin that reads assistant replies aloud
with a **fully local Russian/English TTS engine** — TeraTTSv2 from
[RuVox](https://github.com/xilec/RuVox), no cloud API, no API key, no GPU.

The browser half contributes a configuration card and a speak action on
finalized assistant replies; the Host half owns settings, Web routes and the
agent tool, and delegates synthesis to a Rust sidecar that hosts the TeraTTSv2
ONNX engine and the RuVox text normalization pipeline.

**Stack:**

| Half | Technology | Location |
|---|---|---|
| Host plugin (Node) | TypeScript, Cordis services, Web routes | `src/` |
| Browser plugin | React 18, DSH client slots, lazy-CJS bundle | `src/client/` |
| Engine sidecar | Rust 2024, TeraTTSv2 ONNX engine (`teratts`), JSON-lines stdio | `service/` |
| Packaging | Nix flake (dev shell + package), just, lefthook | `flake.nix`, `nix/` |

**The engine is not duplicated here.** `teratts`, `tts-contract` and the
normalization pipeline (`tts-normalize`) are workspace crates of the RuVox
repository, consumed as git dependencies pinned by revision; this repository
only owns the service plumbing, the protocol and the plugin.

## Documentation

| File / Section | Description |
|----------------|-------------|
| [openspec/](openspec/) | Behavior specs (`specs/`, source of truth) and change proposals |
| [ai/rules/](ai/rules/) | Hard rules ([conventions](ai/rules/conventions.md)) and craft standard ([code-quality](ai/rules/code-quality.md)) |
| [CONTEXT.md](CONTEXT.md) | Domain glossary — canonical terms and avoid-lists |
| [service/README.md](service/README.md) | Service protocol and how to check the crate |
| [CHANGELOG.md](CHANGELOG.md) | User-visible changes |

## Quick start

> All commands run through `nix develop -c "..."` — `cargo`, `npm`, `just` and
> the rest of the toolchain exist only inside the dev shell (`nix/devshell.nix`).

```bash
nix develop -c just install      # npm dependencies (plugin half)
nix develop -c just build        # tsc + tsdown → lib/ (committed on purpose)
nix develop -c just test         # plugin unit tests + service cargo tests
nix develop -c just lint         # fmt, clippy, typecheck
nix develop -c just validate     # OpenSpec specs
nix build .#dsh-ru-tts           # plugin half (lib/ + manifest + runtime deps)
nix build .#dsh-ru-tts-service   # Rust sidecar as a nix package
```

Installing into a DSH profile is done by the operator, not by CI:

```bash
nix develop -c just build              # rebuild lib/ after changes
dsh plugin --profile <name> add .       # install the checkout
nix build .#dsh-ru-tts                 # or build the plugin package and
dsh plugin --profile <name> add /nix/store/…-dsh-ru-tts   # install that path
```

## Project layout

```
/
├── src/                    # Host half (Cordis plugin, settings, Web routes, tool)
│   └── client/             # Browser half (slots, player, config card, history)
├── tests/                  # node:test unit tests + isolated DSH_HOME setup
├── tests/e2e/              # profile-level e2e: harness, scripted model provider
├── scripts/                # local e2e stubs
├── service/                # Rust sidecar (dsh-ru-tts-service)
│   └── src/                # main.rs (stdio loop) + protocol.rs (wire format)
├── nix/                    # devshell
├── flake.nix               # dev shell, checks, package (Linux only for now)
├── openspec/               # specs (source of truth) + changes
├── ai/rules/               # conventions + craft standard
├── .agents/                # project skills and the reviewer subagent
└── .github/workflows/ci.yml
```

## Architecture boundaries

- **Plugin ↔ service:** only through the newline-delimited JSON protocol on
  stdin/stdout (`service/src/protocol.rs`). The Host spawns one service process
  per profile, keeps it warm between syntheses and restarts it after a crash.
  No shared memory, no HTTP server, no direct engine calls from Node.
- **Engine code lives in RuVox**, not here. If the engine needs a fix, it is
  fixed in the RuVox repository (the `teratts` / `tts-normalize` / `tts-contract`
  workspace crates) and the pinned revision is bumped here. Do not copy engine
  or normalization code into this repo.
- **Browser half** never touches the service directly: it calls the plugin's
  Web routes, which call the service.
- **Model bundle:** the service verifies `manifest.json` (size + sha256 per
  file) before opening any ONNX session, exactly like RuVox. The settings card
  downloads the bundle from the RuVox release assets, or uses an existing RuVox
  bundle path.

## Development workflow

- Spec-driven: a behavior change starts as an OpenSpec change
  (`openspec-propose`), is implemented (`openspec-apply-change`), reviewed and
  archived. Specs under `openspec/specs/` win over any other document.
- Before a PR, run the `dsh-ru-tts-reviewer` subagent over the branch diff.
- Commit format: `<type>(<module>): <short desc>`, English, no AI-assistant
  attribution (`Co-Authored-By`, `Generated with`, …) — ever.
- Pre-commit hooks (lefthook) run fmt/typecheck; pre-push runs clippy and the
  test suites. Commit and push from inside `nix develop`.

## Testing gates

```bash
nix develop -c just lint     # cargo fmt --check, clippy -D warnings, tsc --noEmit
nix develop -c just test     # node --test + cargo test
nix develop -c just e2e      # profile-level end-to-end (scripted model + engine)
nix develop -c just e2e-gui  # browser end-to-end: speak entry, player, settings card
```

- Plugin tests must not touch the developer's real `~/.dsh` — `tests/setup.mjs`
  points `DSH_HOME` at a temporary profile before the suites run.
- Service tests are pure protocol tests; the engine integration test is
  bundle-gated (`TERATTS_BUNDLE` + `ORT_DYLIB_PATH`) and skips when either is
  unset.
- `tests/e2e/` boots throwaway profiles with a scripted model provider
  (`tests/e2e/mock-llm/`, no network model or API key) and the real engine; the
  audio suites skip without `DSH_RU_TTS_SERVICE` + `TERATTS_BUNDLE`. The
  launcher is `DSH_REAL`/`dsh-real`, never the nix `dsh` wrapper that seeds a
  home from the developer's configuration.
- `tests/e2e/gui.test.mjs` drives a real headless Chromium over the DevTools
  protocol (the dev shell ships one; `DSH_E2E_BROWSER` picks another binary).
  It installs the checkout into the profile with `dsh plugin add`, because the
  Plugins page and the settings card read the installed package list rather
  than the bundle list.
- A change to text normalization is verified in RuVox (golden fixtures there),
  not re-tested here.

## TypeScript / React

- `strict: true`, `verbatimModuleSyntax`, no `any` — use `unknown` + narrowing.
- Function components only; no `React.FC`; hooks-first.
- The browser bundle is a lazy-CJS factory built by `tsdown`; platform modules
  (`react`, `@deepseek-ai/cordis`, …) stay external, everything else inlines.

## Rust

- Edition 2024 (MSRV 1.85).
- `serde` for the wire format, `thiserror` for domain errors, `tracing` for
  logging (stderr only — stdout carries the protocol).
- No `unwrap` in production paths; `expect` only for unreachable states with a
  message explaining why.
- `cargo fmt` and `cargo clippy -- -D warnings` must be clean.

## Licensing

- The repository is **GPL-3.0-only**. The engine crates (RuVox) are
  GPL-3.0-only as well; the model weights are Open RAIL-M with a commercial
  attribution condition, and RUAccent assets are MIT — see
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Public product descriptions
  must credit "Text-to-speech powered by TeraTTSv2 by TeraSpace".
