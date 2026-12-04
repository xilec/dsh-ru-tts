## Context

The Host already resolves a bundle directory (`resolveBundlePath`, blank →
`$XDG_DATA_HOME/ruvox/teratts` or the RuVox default), passes it to the sidecar
as `--bundle`, and reports readiness through `engineStatus`. The sidecar
(`teratts::Manifest::load`) checks `manifest.json`'s format version and, on the
availability probe, only stat-compares sizes — hashing stays on the
verification path. Nothing in the plugin fetches data.

The bundle format is flat by construction: `teratts/export` writes
`manifest.json` with `files[]` carrying `path` (bundle-relative), `asset` (flat
release asset name; `/` is not allowed on release assets), `size` and `sha256`.
RuVox publishes release assets; the export README already expects "the
downloader" to verify against this manifest. Total size is about 410 MiB, the
largest single file is a several-hundred-megabyte ONNX model.

Constraints: the Host runs inside a Node process owned by the DSH profile; it
must not block the event loop, must not require native modules, and must leave
the profile in a working state after a crash or cancellation. The browser half
can only reach the Host through registered Web routes.

## Goals / Non-Goals

**Goals:**

- Turn a release base URL into a verified bundle directory with one call, with
  progress that the card can render.
- Never let the engine see a partially written bundle (the engine's own
  readiness probe must not flip to "present" mid-download).
- Recover from an interrupted download without re-fetching 410 MiB.
- Refuse manifests and files that do not match their recorded size/sha256.

**Non-Goals:**

- Auto-updating an installed, valid bundle when a newer release appears. The
  card shows the installed version; re-downloading is an explicit action.
- Downloading individual voice packs or partial bundles. The manifest is one
  unit.
- A CLI. The operator path stays `dsh` + the card; a CLI can wrap the same
  routes later.
- Modifying the sidecar protocol or its process lifecycle.

## Decisions

**D1. The downloader lives in the Host, not the sidecar.** Rejected: a
`download` method on the JSON-lines protocol. The sidecar would need HTTP,
progress events, cancel semantics and its own storage policy, and the Host
would still own the routes and the UI. Node has `fetch`, streams and `crypto`
in the standard library; the download runs as an async task with its own
`AbortController`, so the sidecar stays a pure engine.

**D2. Staging directory + rename, manifest last.** Files are written to
`<bundlePath>.partial/` (sibling of the destination), verified there, then
moved with `rename` into `<bundlePath>`, and `manifest.json` is moved last.
`rename` is atomic within a filesystem, so the engine either sees the old tree
or the complete new one. Rejected: writing in place — a crash mid-write leaves
a directory whose manifest and sizes disagree, and the engine's size-only probe
may accept it and fail later at ONNX load.

**D3. Plan by diff, not by wipe.** The planner compares the manifest against
the destination: a file is skipped when it exists with the recorded size and
sha256, re-used from the staging directory when there, and downloaded
otherwise. This makes a retry after an interrupted run cheap and lets an
unchanged voice set survive a bundle version bump. Rejected: delete-then-fetch
— 410 MiB re-downloaded for a one-file change, and a failed retry destroys a
working bundle.

**D4. Resume with a range request.** An interrupted file leaves `<name>.part`
plus a sidecar record of its asset and bytes; the next run asks for
`Range: bytes=<n>-` and appends. Servers that ignore ranges (or answer `200`
instead of `206`) cause a truncate-and-restart, which is correct, just slower.
Rejected: no resume — a 400 MiB file over a flaky link would never finish.

**D5. One download per Host, exposed as a service.** The downloader is a
Cordis service (`ctx.downloader`) holding the current task; `start()` answers
`409` when a task is live, `cancel()` aborts it, `status()` returns a snapshot.
Rejected: per-request state in the route closure — invisible to the card,
impossible to cancel, duplicated when the profile mounts the plugin twice.

**D6. Progress is polled, not pushed.** The card polls
`GET /api/ru-tts/bundle` every second while a task is live; the route returns
phase, file index, bytes done/total, current file, bytes per second and the
installed manifest summary. Rejected: server-sent events — the DSH Web surface
has no SSE helper for plugins, and the download is a foreground, user-initiated
action where a second of latency is irrelevant.

**D7. Source is one base URL plus the manifest name.** `bundleUrl` defaults to
the RuVox release `latest/download` base; a file's URL is
`<base>/<asset>` with the asset name URL-encoded. The manifest itself is
`<base>/manifest.json`. Only `https:` is accepted unless the host is loopback
(the e2e fixture uses `http://127.0.0.1:<port>`). Rejected: a per-file URL
table — the manifest already carries flat asset names, and duplicating URLs in
config would drift.

**D8. Verification is mandatory and cheap.** Every downloaded file is hashed
while streaming (no second read), compared to the manifest, and its byte count
checked. The manifest itself is parsed, `format_version` enforced, entries
validated (relative, no `..`, unique, non-empty, asset name flat) before any
network call for a file. A manifest that fails validation changes nothing on
disk.

## Risks / Trade-offs

- **Partial staging directories accumulate after a crash** → the planner
  re-uses verified files from `.partial/`, and `cancel` leaves the staging
  directory in place on purpose; a "clear" action is out of scope, and the card
  reports the staging size when it is non-empty.
- **GitHub `latest/download` moves under the user** → the manifest records
  `bundle_version`, the card shows the installed version, and a download always
  targets the manifest it just fetched; a version change while files stream is
  impossible because planning pins the manifest bytes for the whole run.
- **Disk space**: 410 MiB download plus up to 410 MiB staging while the old
  bundle exists. Pre-flight uses `statfs` on the destination and answers a
  `bundle-download-failed` with the required bytes when short.
- **Hashing 410 MiB on a slow CPU** adds a few seconds after the last byte;
  it happens while streaming, so the visible cost is only the final flush.
- **Loopback HTTP allowance** is a deliberate test seam; the settings card
  labels a non-HTTPS source, and the route still refuses non-loopback `http:`.

## Migration Plan

No data migration: a profile that already has a valid bundle keeps it, and the
first download is opt-in from the card. Rolling back means removing the new
routes and the card's download control; an installed bundle stays valid because
the format is RuVox's, not the downloader's.

## Open Questions

- Should the card offer "check for a newer bundle" (a manifest fetch without a
  download)? Deferred: it doubles the route surface for a rare action, and the
  installed version can be compared by hand.
- Should the staging directory be configurable? Deferred until someone needs
  it on a different filesystem than the bundle.
