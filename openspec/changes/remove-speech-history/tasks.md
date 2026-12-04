## 1. Host removal

- [x] 1.1 Delete `src/recordings.ts` and the recordings types, path constants and header constant from `src/settings.ts`
- [x] 1.2 Remove the `/recordings`, `/resynth`, `/version` and `/file` routes and their imports from `src/index.ts`
- [x] 1.3 Remove WAV accumulation and `save` handling from the PCM and Opus stream routes and from the browser `openOpusSpeech` call
- [x] 1.4 Remove the history archive from `ru-tts-say`, keeping the workspace WAV and its write failure behavior

## 2. Browser removal

- [x] 2.1 Delete `RecordingsPage.tsx` and `RecordingsList.tsx`, their slot types and their registration in `src/client/index.ts`
- [x] 2.2 Remove the recordings API helpers and types from `src/client/api.ts` and the history locale keys and styles
- [x] 2.3 Keep the configuration card and the Speech cache block in `settings.section`

## 3. Specs, docs and tests

- [x] 3.1 Apply the delta specs: remove the history requirements and update the streaming route and say tool
- [x] 3.2 Update README and CONTEXT; propose a CHANGELOG entry for approval
- [x] 3.3 Remove `tests/recordings.test.mjs` and update unit and e2e tests that asserted history entries
- [x] 3.4 Update the e2e harness helpers and README that referenced the recordings directory

## 4. Verification

- [x] 4.1 Rebuild `lib/` and run `just lint`, `just test`, `just validate` and the Opus route e2e suite
- [x] 4.2 Verify manually that replay hits the cache and that no `ru-tts-recordings` directory is created
