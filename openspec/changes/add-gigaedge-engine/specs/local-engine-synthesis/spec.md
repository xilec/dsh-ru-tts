## ADDED Requirements

### Requirement: Engine selection

The Host MUST read an `engine` setting with the values `teratts` and `gigaedge`
(default `gigaedge`), MUST pass the selection to the sidecar as `--engine`
(falling back to `DSH_RU_TTS_ENGINE`), and MUST publish the selection's contract
identity (`terattsv2-distilled` or `gigaedge-tts`) in the status view. Changing
the setting MUST start a fresh sidecar process instead of retargeting the loaded
one. A stored value outside the two ids MUST resolve to the default without
blocking the other settings, and the status view MUST name the selected engine
even while the engine is cold.

#### Scenario: Default engine

- **WHEN** the settings section carries no `engine` value
- **THEN** the Host starts the sidecar with `--engine gigaedge` and the status
  view reports `gigaedge-tts`

#### Scenario: Switching engines restarts the sidecar

- **WHEN** the operator changes `engine` from `gigaedge` to `teratts`
- **THEN** the previous process is retired and the next request reaches a
  sidecar started with `--engine teratts`

#### Scenario: Stale stored value

- **WHEN** the stored `engine` is `terattsv2-distilled`
- **THEN** the Host uses `gigaedge` and the other fields keep their values

## MODIFIED Requirements

### Requirement: Model warm-up

A cold sidecar MUST NOT make synthesis impossible. When the voice has to come
from the bundle, the Host MUST load the model through `warmup` before reading
the voice list. The status route MUST NOT load the model: it reports what the
process knows (identity, readiness, voices, why it is not ready) and the first
synthesis pays the load. The browser MUST NOT refuse a read-aloud solely
because the last status read reported the engine as not ready, and a successful
synthesis MUST refresh the status mirror.

#### Scenario: First read-aloud on a cold process

- **WHEN** the engine has not loaded the bundle and no voice is configured
- **THEN** the Host warms the engine, uses the selected engine's default voice
  when the bundle offers it (otherwise the bundle's first voice), and returns
  the WAV

#### Scenario: Status stays fast on a cold engine

- **WHEN** the status route runs before the model is loaded
- **THEN** it answers not-ready with the bundle detail and does not load the
  model

#### Scenario: Successful synthesis refreshes the status

- **WHEN** a synthesis or audition returns audio
- **THEN** the status mirror is re-read and the card shows the engine as ready

### Requirement: Engine settings resolution

The Host MUST resolve a settings section into an engine configuration where an
explicit `servicePath` or `bundlePath` is used verbatim, and blanks fall back in
this order: `DSH_RU_TTS_SERVICE`/`DSH_RU_TTS_BUNDLE`, the workspace build under
`service/target/{release,debug}`, and the selected engine's data directory
(`$XDG_DATA_HOME/ruvox/gigaedge` for GigaEdge, `$XDG_DATA_HOME/ruvox/teratts`
for TeraTTSv2). Speech settings come from the per-model voice map (see below):
its `default` entry defines the voice and reading modes a synthesis without a
known answer model uses, and a fresh install's entry voice is the selected
engine's default (`voice_2` for GigaEdge, `ru_m5` for TeraTTSv2; empty means the
bundle's first voice). `maxChars` MUST default to 4000 and `timeoutMs` to
120000; non-positive budgets MUST be ignored in favour of the default. The map
lives in one JSON-string setting, and top-level `voice`/`codeBlockMode`/
`englishReading`/`tableMode` values written before the map existed MUST migrate
into its `default` entry.

#### Scenario: Explicit path wins even when it does not exist

- **WHEN** the section sets `servicePath: /opt/bin/svc` and that file is absent
- **THEN** the resolved configuration still points at `/opt/bin/svc`, so the
  spawn error names the configured path instead of a silently substituted one

#### Scenario: Blank paths resolve to the selected engine

- **WHEN** the section sets no paths and `engine` is `gigaedge`
- **THEN** the bundle resolves under `$XDG_DATA_HOME/ruvox/gigaedge` (or
  `~/.local/share/ruvox/gigaedge`) and the binary under the workspace build

#### Scenario: Blank paths on TeraTTSv2

- **WHEN** the section sets no paths and `engine` is `teratts`
- **THEN** the bundle resolves under `$XDG_DATA_HOME/ruvox/teratts`

### Requirement: One sidecar per Host process

The Host MUST start at most one sidecar process per
binary/bundle/engine/ORT/timeout combination, reuse it across syntheses, and
shut it down when the plugin is disposed or the plugin's fiber stops. Changing
any of those settings MUST start a fresh process instead of retargeting the
loaded one.

#### Scenario: Reuse across syntheses

- **WHEN** two syntheses run with the same configuration
- **THEN** both are served by the same process and the model is loaded once

#### Scenario: Engine change starts a fresh process

- **WHEN** the `engine` setting changes between two syntheses
- **THEN** the second synthesis reaches a new process rather than the loaded one

#### Scenario: Plugin dispose stops the child

- **WHEN** the plugin's effect scope is disposed
- **THEN** the sidecar receives `shutdown` and no child process is left running

### Requirement: Voice selection

The Host MUST synthesize with the request's voice when present, verbatim and
without substitution. Otherwise it MUST use the voice of the entry the answer's
model resolves to when the selected engine's bundle offers it; when the bundle
does not offer it, the engine default (`voice_2` for GigaEdge, `ru_m5` for
TeraTTSv2) MUST be used when offered, and the bundle's first voice otherwise.
When the bundle lists no voices and the request names no voice, the request MUST
fail with `not-configured` and the configured `detail`. When the voice must come
from the bundle, the Host MUST warm the engine before reading the voice list.

#### Scenario: Per-request override

- **WHEN** the settings voice is `ru-default` and the request names `ru-other`
- **THEN** the sidecar is asked for `ru-other`

#### Scenario: Explicit voice is never substituted

- **WHEN** the request names `ru-other` and the selected bundle does not list it
- **THEN** the request fails with `voice-unknown` instead of falling back

#### Scenario: Saved voice the engine does not offer

- **WHEN** the saved voice is `ru_m5` and the selected engine is GigaEdge
- **THEN** the synthesis uses `voice_2` when the bundle offers it, else the
  bundle's first voice

#### Scenario: Bundle without voices

- **WHEN** the engine reports no voices and no voice is configured
- **THEN** the request fails with `not-configured`

### Requirement: Status route

`GET /api/ru-tts/status` MUST answer `200` with a JSON view carrying `ready`,
`engine`, `bundlePath`, `voices`, `voice` and `detail`. The `engine` field MUST
be the selected engine's contract identity even while the engine is cold, and
`voice` MUST be the effective voice after the selection rules above. It MUST
answer `200` even when the engine cannot start, putting the reason into
`detail`, so the settings UI can render instead of failing.

#### Scenario: Engine not ready

- **WHEN** the sidecar cannot be spawned
- **THEN** the status answer is `200` with `ready: false`, the selected engine's
  identity, and a non-empty `detail`, and no other route is required to succeed

#### Scenario: Cold GigaEdge status

- **WHEN** `engine` is `gigaedge` and the model has not loaded
- **THEN** the status view reports `gigaedge-tts` and the GigaEdge bundle path
  without loading the model
