# Delta: local-engine-synthesis

## ADDED Requirements

### Requirement: Synthesis through the shared engine contract

The service SHALL hold a loaded engine as `Box<dyn tts_engine::StreamingEngine>`
and SHALL synthesize through `StreamingEngine::synthesize` only. It SHALL feed
the normalized text and the pipeline's spans unchanged as one `SynthesisInput`,
and SHALL NOT split text into segments, neutralize markup or pass a chunk
policy itself; those decisions belong to the engine.

The service SHALL report the engine identity, sample rate and voices from the
contract accessors, and SHALL derive `duration_sec` from the returned
`Summary` (samples divided by the sample rate). The JSON protocol and the frame
formats SHALL NOT change.

#### Scenario: Text reaches the engine with its spans

- WHEN the pipeline returns normalized text and spans for a request
- THEN the service passes them to the engine in one `SynthesisInput`
- AND no host-side segment planning runs

#### Scenario: The engine describes itself

- WHEN `describe` answers from a loaded engine
- THEN `engine`, `sample_rate` and `voices` come from the engine's contract
  accessors, and match the loaded bundle

#### Scenario: A pre-cancelled request stops before audio

- WHEN the cancellation flag is already set before the engine call
- THEN the contract's token starts cancelled, the call returns `cancelled`, and
  no audio frame is sent

#### Scenario: Cancellation between frames stops the stream

- WHEN `cancel` flips the flag while the stream is running
- THEN the sink stops forwarding at the next part, the engine returns
  `cancelled`, and the error frame closes the request

#### Scenario: A slow consumer cancels the rest

- WHEN writing a frame to the response channel fails
- THEN the service cancels the token and stops synthesizing the rest of the
  text

### Requirement: Standalone service crate

The service crate SHALL declare an empty `[workspace]` so
`cargo test --manifest-path service/Cargo.toml` resolves the crate as a
standalone package even when the checkout is nested inside another Rust
workspace.

#### Scenario: Nested checkout still builds

- WHEN the repository is checked out inside a directory that has its own
  `Cargo.toml`
- THEN the service crate's manifest declares its own workspace and the crate
  builds without being added to the parent workspace
