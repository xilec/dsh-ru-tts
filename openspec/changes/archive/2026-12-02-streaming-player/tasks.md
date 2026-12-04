## 1. Streaming core

- [x] 1.1 Add `PcmStream` with a carry byte and random-access reads, with unit tests
- [x] 1.2 Reschedule `StreamPlayer` from the retained buffer: seek, rate, volume, finish/drained
- [x] 1.3 Keep the finished-take handoff intact

## 2. Controls

- [x] 2.1 Add rate, volume and buffered props to `PlayerBar`, with the wheel on the rate field
- [x] 2.2 Add pin support and the fixed overlay styles
- [x] 2.3 Persist rate and volume and apply them to every player
- [x] 2.4 Wire seeking, rate and volume in `SpeakAction`, including during streaming
- [x] 2.5 Add the new copy keys and styles

## 3. Verification

- [x] 3.1 Cover the stream assembly and the controls in unit/browser tests
- [x] 3.2 Run the live streaming check and confirm chunk alignment and playback
- [x] 3.3 Archive the change, update README/CHANGELOG, run all gates
