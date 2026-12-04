## Why

DeepSeek Harness 0.2.3 moved request admission into the WebServer: routes no
longer see a per-connection fence object, and an unauthenticated request is
refused before the handler runs. The migration commit updated the live
`local-engine-synthesis` requirement directly, so the behaviour is correct but
the change history has no proposal or archive entry for it. This change records
that delta so the spec's past can be reconstructed from `openspec/changes/`.

## What Changes

- **Route authorization wording.** The requirement now states that every route
  relies on the WebServer's authentication admission, which requires a valid
  browser credential by default, instead of describing the removed
  Host/Origin and browser-authentication fence.
- **No behaviour change** beyond what 0.2.3 already enforces: the routes keep
  their paths, statuses and payloads, and the handler still never touches the
  engine for a refused request.

## Impact

- Affected specs: `local-engine-synthesis` (Route authorization).
- Affected code: none; the Host already runs on the WebServer admission after
  the 0.2.3 migration.
