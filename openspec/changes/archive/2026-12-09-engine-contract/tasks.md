# Tasks

- [x] 1.1 Bump the RuVox git rev and add the `tts-engine` dependency.
- [x] 1.2 Replace the engine field with `Box<dyn StreamingEngine>`; delete the local segment planning, code-markup neutralization and chunk-policy plumbing.
- [x] 1.3 Build `SynthesisInput` from the pipeline output and collect/encode the sink parts for both wire routes.
- [x] 1.4 Bridge the protocol cancellation flag to `CancelToken` and keep the instance reusable.
- [x] 1.5 Report identity, rate and voices through the contract accessors; keep the protocol unchanged.
- [x] 1.6 Add tests for the input construction, the cancellation bridge and the removed helpers' replacements.
- [x] 2.1 Run the service gates (`cargo fmt`, clippy `-D warnings`, `cargo test`).
- [x] 2.2 Archive the delta spec with the change.
