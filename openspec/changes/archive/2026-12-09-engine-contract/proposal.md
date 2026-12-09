# Drive synthesis through the shared engine contract

## Why

The service pins the RuVox engine crates and currently repeats the engine's
planning: it splits normalized text into language segments, neutralizes code
markup and passes the engine's own chunk policy back to it. RuVox now ships
`tts_engine::StreamingEngine`, where the engine owns that plan, and the service
is the remaining host with a private copy.

## What Changes

- The pinned RuVox revision moves to the merge commit that contains the shared
  contract, and the service depends on `tts-engine`.
- `SynthEngine` holds `Box<dyn tts_engine::StreamingEngine>`; the local
  `segments_for`, `neutralize_code_markup`, chunk-policy plumbing and
  engine-specific summary types are deleted, and the `AtomicBool` hand-off is
  replaced by the contract's `CancelToken`.
- Normalized text and the pipeline's spans go to
  `StreamingEngine::synthesize` as one `SynthesisInput`; the sink encodes PCM16
  and the buffered route collects samples for the WAV frame.
- The protocol's cancellation flag is bridged to the contract's `CancelToken`;
  a cancelled request starts the token cancelled, and the sink flips it when
  the flag appears between frames.
- `describe` reports the engine's own identity, rate and voices from the
  contract accessors; the wire protocol and the JSON methods do not change.
- The service crate declares `[workspace]` so it stays a standalone package
  when the checkout is nested inside another Rust workspace.
