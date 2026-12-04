## 1. Sidecar

- [x] 1.1 Install a `tracing` subscriber on stderr with an `EnvFilter` from `RUST_LOG`
- [x] 1.2 Default the filter to `info,ort=warn` and verify engine events appear
- [x] 1.3 Log the service start, synthesis requests, failures and shutdown

## 2. Host

- [x] 2.1 Add the rotating log and its unit tests
- [x] 2.2 Forward sidecar stderr and the download lifecycle into it
- [x] 2.3 Pin down that a broken log target never fails a request

## 3. Verification

- [x] 3.1 Assert the download lifecycle in the bundle e2e suite
- [x] 3.2 Run build, test, lint, validate and the bundle e2e suite
