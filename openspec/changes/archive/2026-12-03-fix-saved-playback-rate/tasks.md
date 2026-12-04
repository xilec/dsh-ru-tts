## 1. Implementation

- [x] 1.1 Add a shared rate helper that sets `defaultPlaybackRate` and `playbackRate`
- [x] 1.2 Apply the helper after source attachment and in `setRate` of the streamed player
- [x] 1.3 Apply the helper in the audition player on creation and preference changes
- [x] 1.4 Rebuild the committed `lib/` output

## 2. Verification

- [x] 2.1 Add a regression test with a media element that resets its rate on source attachment
- [x] 2.2 Run `just lint` and `just test` with the new test
- [x] 2.3 Validate the OpenSpec change and confirm the behavior in a headless browser
