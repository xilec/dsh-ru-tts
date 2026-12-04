## Context

The service contract already says diagnostics go to stderr only. Nothing
consumed them: the sidecar had no subscriber, and the Host's `log` hook was
never wired in `src/tts.ts`. Ring buffers in memory were rejected in the
earlier protocol design, so the useful place for the evidence is a file the
operator can read after the fact.

## Goals / Non-Goals

**Goals:**

- Engine events visible without rebuilding or attaching a debugger.
- One log location per profile, bounded in size and file count.
- No new failure mode: logging problems stay invisible to requests.

**Non-Goals:**

- Shipping logs anywhere, exposing them in the UI, or rotating by date.

## Decisions

### EnvFilter in the sidecar, defaulting to `info,ort=warn`

`tracing-subscriber` with `env-filter` is the smallest dependency that turns the
engine's existing macros into output. The default keeps the engine's own events
and silences the ONNX Runtime crate, which logs every session option at `info`.
`RUST_LOG` stays the standard override, so `RUST_LOG=debug` remains possible
without a rebuild.

Alternative rejected: a custom logger writing structured JSON. The protocol
already has stable codes; plain stderr lines survive better in a support
conversation.

### The rotation lives in the Host, in plain Node

The Host owns the file because it owns the profile directory and already
receives stderr. `RotatingLog` appends synchronously and rotates before a line
that would overflow the active file: rename the active one to `.1`, shift the
archives, drop the oldest. Synchronous writes keep a line that survives a crash;
the volume is a handful of lines per synthesis.

Alternatives rejected: `tracing-appender` in the sidecar (a Rust file logger
with its own rotation policy, separate from the Host lifecycle), and an
in-memory ring buffer (lost exactly when a crash matters).

### Best-effort by construction

Both log paths swallow write errors. A full disk must degrade the diagnostics,
not the speech path; the unit test pins down that a target that cannot be
created does not throw.

## Risks / Trade-offs

- [A noisy future engine target floods the file] → Size and file caps bound the
  disk use; rotation drops the oldest entries first.
- [Two plugin instances write the same file] → DSH boots one profile per
  process, and appends are small; the file is profile-scoped, so instances of
  different profiles never collide.
- [Engine events at `info` include user text] → Synthesis failures may name a
  voice or a bundle path; the log is profile-local and never leaves the
  machine.

## Open Questions

None.
