# Profile-level end-to-end tests

These suites boot a real DeepSeek Harness profile against the built plugin and
a real sidecar. Nothing reaches the network model and nothing touches the
developer's `~/.dsh`: every run gets a throwaway home under `tmp/`.

- `mock-llm/index.mjs` — a Cordis plugin that registers a `mock` provider with
  one scripted model. The reply is chosen by a marker in the prompt:
  `[[short]]`, `[[rich]]` (headings, table, list, code fence, link, image),
  `[[long]]` (five Markdown paragraphs, more than one engine chunk),
  `[[slow]]` (held open for about a second so the browser can observe the
  running state), `[[say]]` (calls the `ru-tts-say` agent tool), `[[ask]]`
  (calls `ask_user_question`, which leaves the question panel in the composer
  seat until the user answers or closes it).
  It runs without a build step and without a dependency of its own.
- `harness.mjs` — the reusable steps: create the home, compose the profile
  (bundle list, `agent-default-model` → `mock/mock-echo`, mock row), symlink the
  plugin, run one headless turn, inspect WAV headers, start the Web surface,
  exchange the launcher token for a cookie, and call routes.

```js
import { Harness } from './harness.mjs'

const harness = new Harness({ profile: 'e2e' })
try {
  const run = await harness.headless('[[say]] озвучь проверку')
  const client = await harness.web()
} finally {
  await harness.dispose()
}
```

`harness.web()` returns a `WebClient` with `json()`/`request()` bound to a
running Web profile, so a route test looks like one function call instead of a
manual token exchange. `harness.wav(path)` reads the header of a WAV produced
by a turn; the `ru-tts-say` tool writes its files under the turn's `tts/`
directory.

## Running

```bash
# Text-only suites (fast, no engine needed)
node --test tests/e2e/mock-model.test.mjs

# Everything; audio suites skip when the engine is absent
DSH_RU_TTS_SERVICE=/path/to/dsh-ru-tts-service \
TERATTS_BUNDLE=/path/to/teratts-bundle \
  just e2e
```

The launcher is `DSH_REAL` when set, otherwise `dsh-real` from `PATH`. Do not
point these tests at the plain `dsh` wrapper from the nix profile: it seeds a
fresh home from the developer's own configuration, which would make a run
depend on the machine. `just e2e` sets `DSH_REAL=dsh-real` by default.

## Verifying a built package

`DSH_RU_TTS_PLUGIN=<path>` installs another copy of the plugin instead of this
checkout. It exists so the nix package can be exercised without trusting it:

```bash
DSH_RU_TTS_PLUGIN=$(nix build .#dsh-ru-tts --no-link --print-out-paths) just e2e
```

`just e2e-nix` does exactly that, and is the check that a change to `src/` did
not break the packaged artefact.

`tests/setup.mjs` does not apply here — these suites manage `DSH_HOME`
themselves.
