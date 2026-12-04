# dsh-ru-tts — code quality (craft rules)

The craft standard for writing and reviewing code here, across six categories.
**Single source — pulled on demand:** the OpenSpec apply skill reads this while
implementing (write to it); `dsh-ru-tts-reviewer` reads it while reviewing (it
flags departures). Project invariants (language, toolchain, architecture
boundaries, licensing, Rust/TS hard rules, testing gates) live in
[conventions.md](./conventions.md) and are not repeated here.

These are heuristics, not absolutes — correctness and clarity win over any
single rule. Each rule names its rationale so you can tell when an exception is
justified.

## Code-to-file layout

How to decompose code across files — optimized for two axes at once.

- **Split by seam (responsibility / cohesion), not by line count.** A line count
  is a prompt to think, never a verdict; mechanical ">1000 lines" splits raise
  coupling (`utils`/`helpers` grab-bags appear). A split is justified only when
  there is a concrete seam.
- **Axis 1 — comfort of writing correct code:** high cohesion (one reason to
  change per file), low coupling, narrow explicit interfaces, no mixed
  abstraction levels, no tangled shared mutable state.
- **Axis 2 — context-window economy:** a task's working set is every file
  needed for a *correct* edit, and coupling multiplies it. Keep core-logic
  files within one read pass (**target ≤ ~1500 lines**); make module boundaries
  narrow and explicit (load an interface, not an implementation); physically
  separate read-only reference material (fixtures, generated code) from edited
  logic; co-locate what changes together.
- **Inline tests over ~750 lines → move to a sibling test file** in the same
  module (Rust: `#[cfg(test)] #[path = "x_tests.rs"] mod tests;` reaching
  privates via `super::*`).
- **Some files are immune to the *size* trigger** (but not to content
  triggers): predominantly declarative data, generated files (`Cargo.lock`,
  `package-lock.json`, `lib/` build output — never hand-edited).
- **Cut well** (when a seam exists): along name clusters / prefixes; extract
  pure leaf functions first; one entry module re-exports, internals private;
  cut downward (helpers into a submodule), not sideways; group by
  feature/domain over technical layer.

## Tests & coverage

- **Cover changed behavior.** New/changed production logic needs a test —
  especially a new public fn, `match` arm, error variant, conditional, or
  boundary. Error paths and edges (empty / zero / boundary / Unicode) are the
  usual misses, not the happy path. Coverage % is a weak signal (Goodhart) — a
  line executed but unasserted is worse than an honest gap.
- **Pin behavior, not existence.** Assert the value / state change / side
  effect, not "doesn't panic" or a bare `is_ok()`. Drive through the **public
  surface** so harmless refactors don't break tests.
- **Protocol changes → protocol tests.** A new method, field or error code in
  `service/src/protocol.rs` gets a parse/serialize test plus a handler test
  that pins the response shape; the plugin's client tests pin the same shape
  from the other side.
- **Deny network, clock and real engines in unit tests.** The service tests
  drive the stdio loop with in-memory buffers; the plugin tests never spawn the
  real service or touch the real `~/.dsh`.
- **Isolation beats cleanup.** A test that writes state must point `DSH_HOME`
  (plugin) or a temp dir (service) at a scratch location instead of relying on
  teardown; a crashed test must not leave residue behind.

## Duplication & reuse

- **Knowledge duplication** (the same fact/rule in 2+ places) is the expensive
  kind: a protocol field name in both `protocol.rs` and the plugin's client, an
  error-code union spelled out twice, a model file list in the loader and the
  downloader. Consolidate at the seam or derive one from the other.
- **Incidental duplication** (similar-looking code that would need a flag to
  merge) is fine — merging it couples unrelated changes.
- **Reuse before writing:** check the RuVox crates, the DSH client primitives
  and the DSH slot catalog before adding a helper, component or hook. A
  re-implemented platform helper is a bug in review.
- **One direction of dependency:** the plugin drives the service, the service
  drives the engine. Never invert it to avoid a protocol change.

## Rust idiom

- `Result` + `thiserror` domain errors; no `anyhow` in library-shaped modules,
  `anyhow` only at the `main` boundary if at all.
- Exhaustive `match` over the protocol enums; adding a variant must fail
  compilation somewhere useful.
- Wire types are `serde` structs/enums with explicit `rename_all = "kebab-case"`
  and documented fields; no `serde_json::Value` in the public surface except
  for method payloads that are genuinely open.
- Blocking work never runs on a protocol reader thread once the engine lands:
  the reader parses, the worker synthesizes, responses are serialized through
  one writer.
- No `unwrap` in production paths; `expect` only for unreachable states with a
  message explaining why.

## TypeScript / React idiom

- `unknown` + narrowing instead of `any`; discriminated unions for wire
  payloads; exhaustive `switch` with a `never` check.
- Components read data from hooks/services; no business data through props
  invented in the browser half.
- Effects clean up what they register (Cordis `effect` returns the disposer).
- No `useEffect` for derived state; compute during render.

## Security

- The service is spawned with an explicit binary path from configuration; never
  from `PATH` or from text the browser sends.
- Request bodies are bounded (the Web route enforces a size limit before JSON
  parsing); the service never reads unbounded input.
- The Web routes sit behind the DSH connection trust fence; no route answers
  before `connection.requestRejection`.
- No secrets in config files, logs or the protocol; paths that come from the
  browser are resolved Host-side and validated.

## Correctness & bugs

- Reproduce → localize → root cause → fix → lock with a test. A fix that only
  silences a symptom is not done (see the `systematic-debugging` skill).
- Errors carry a stable code from the protocol union; a new failure mode gets a
  new code, not a reused one.
- State machines (process lifecycle, request queue) document their states and
  transitions next to the code; a transition that cannot happen is rejected
  explicitly, not by falling through.
