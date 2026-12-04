## 1. Manifest and source

- [x] 1.1 Point the default bundle source at the `teratts-models-v1` tag and add `DEFAULT_ACCENT_URL` for `ruaccent-nn-v1`
- [x] 1.2 Accept `bundle_version` as a positive integer or a string and normalize it to a string
- [x] 1.3 Refuse a manifest that names another component with `bundle-component-mismatch` and a tag hint
- [x] 1.4 Add the accent manifest parser (`component`, `variants`, per-variant file rules) and variant selection

## 2. Accent installation

- [x] 2.1 Add accent placement and probe helpers (`accentRoot`, `accentPaths`, `installedAccent`)
- [x] 2.2 Add atomic promotion: variant rename, `installed.json` write, retired copy and other-variant cleanup
- [x] 2.3 Teach the downloader the `accent` component: manifest fetch, plan, transfer, promotion and status fields
- [x] 2.4 Extend the start route body with `component` and `variant` and map the new failure codes

## 3. Settings and card

- [x] 3.1 Add `accentUrl` and `accentVariant` settings to the Host config, settings type and form controller
- [x] 3.2 Extend the browser API types and the start call for the component and variant
- [x] 3.3 Render the accent section with its installed state, download action, progress and failure copy
- [x] 3.4 Add the accent locale keys and the two configuration fields

## 4. Engine pin

- [x] 4.1 Bump the RuVox revision in `service/Cargo.toml` and refresh `service/Cargo.lock`
- [x] 4.2 Update `nix/service.nix` output hashes and build the sidecar
- [x] 4.3 Run the service tests and confirm the public `teratts` API used by the service is unchanged

## 5. Tests and docs

- [x] 5.1 Commit manifest fixtures from both live releases and extend the download unit tests
- [x] 5.2 Add accent unit tests: parser, variants, placement, install, failed replacement, probe
- [x] 5.3 Add bundle-route e2e coverage for the accent component and the component mismatch
- [x] 5.4 Run a live download against the real releases and verify the engine loads the accent component
- [x] 5.5 Update README, CHANGELOG and CONTEXT.md where the component vocabulary appears
- [x] 5.6 Run build, test, lint and validate; archive the change after review
