# Design

## One plan, inside the engine

The service used to own the planning the RuVox engine now performs: the local
`segments_for` split the pipeline's spans into language runs, and
`neutralize_code_markup` replaced tag delimiters inside code spans. Both are
deleted. `SynthesisInput { text, spans }` carries the pipeline output as-is, so
the engine that renders it is also the one that decides sentence boundaries,
chunk limits, span pauses and markup handling.

The service keeps what is genuinely host-side: the normalization pipeline, the
dictionary, the code-block/English-reading settings and the PCM16 wire
encoding.

## Object safety and construction

`StreamingEngine::load` is `where Self: Sized`, so the sidecar constructs the
concrete TeraTTSv2 engine once and stores it as `Box<dyn StreamingEngine>`. The
rest of the code (`synthesize`, accessors) is object-safe, which is what lets
the host stop naming the engine's text mechanics. A second engine becomes a
different constructor, not a second code path.

## Cancellation

The protocol cancels through an `AtomicBool` shared with the worker, while the
contract takes a `CancelToken`. `CancelBridge` owns both: it starts the token
cancelled when the flag is already set (so `synthesize` returns `Cancelled`
before planning), and the sink checks `stopped()` before forwarding a part,
which also cancels the token. After cancellation the sink sees no further
frame, the call returns `Cancelled`, and the loaded engine stays reusable.

A failed write to the response channel cancels the token the same way, which
keeps a dead stdout from synthesizing the rest of a long reply.

## Durations

`Summary` carries samples and the rate, so both routes compute
`duration_sec = samples / sample_rate` through one helper instead of relying on
an engine-specific summary type. The streaming route forwards every part as
soon as the engine produces it. The WAV route collects the sink samples and
encodes them with the TeraTTSv2 encoder, which fixes 44.1 kHz: a second engine
brings its own WAV encoder (or the route learns the rate) before it can use
that path.
