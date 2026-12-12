# CONTEXT.md — domain glossary

Canonical terms for this project. Specs, code comments, commit messages and
review reports use these words with these meanings; the "avoid" column lists
synonyms that have caused confusion elsewhere.

| Term | Meaning | Avoid |
|---|---|---|
| **plugin** | The npm package `@rutts/dsh-ru-tts`: a Cordis Host plugin plus the browser half it mounts through `dsh.client`. | "extension", "addon" |
| **Host half** | `src/` outside `src/client/`: settings schema, Web routes (`/api/ru-tts/*`), service supervision, the `ru-tts-say` agent tool, audio cache storage. Runs in the DSH host process. | "backend", "server" |
| **browser half** | `src/client/`: React components registered into DSH client slots (speak action, speech dock, document control, document player, config card) and built into `lib/client.js`. | "frontend", "web plugin" |
| **service** | `dsh-ru-tts-service`, the Rust sidecar process in `service/`. Owns the engine, the model load and the synthesis queue. | "daemon", "server", "ttsd" |
| **engine** | One of the two ONNX inference stacks behind the shared `tts-engine` contract: GigaEdge (24 kHz, two voices, the default) or TeraTTSv2 (44.1 kHz, ten voices). The `engine` setting selects it per profile. | "model", "TTS" |
| **GigaEdge** | The default engine and its bundle: model id `tts.oss.1.0.0`, 24 kHz, `voice_1` Female and `voice_2` Male, Latin text narrated letter by letter. | "giga", "new engine" |
| **TeraTTSv2** | The alternative engine and its bundle (`teratts` crate): 44.1 kHz, ten voices, English read natively, optional RUAccent accentuation. | "old engine", "teratts" alone |
| **bundle** | The verified model directory of one engine: `manifest.json`, the ONNX graphs, voice styles and any engine-specific assets; GigaEdge lives in `ruvox/gigaedge`, TeraTTSv2 in `ruvox/teratts`. | "model files", "weights dir" |
| **manifest** | `manifest.json` inside a bundle: format version, model id, voices, per-file size and sha256. The accent component has its own manifest: format version, `component: ruaccent-nn`, and variants with per-file size and sha256. | "index" |
| **accent component** | The optional RUAccent neural accentuation models for TeraTTSv2, installed next to its bundle in `<dirname(bundlePath)>/ruaccent-nn/<variant>` with an `installed.json` record. Only one variant (`int8` or `fp32`) is installed at a time; GigaEdge has no accent component. | "accentizer" (the class), "ruaccent" alone |
| **voice** | A style shipped in the selected engine's bundle: `voice_1`/`voice_2` for GigaEdge, `ru_m5`, `eng_f3` and others for TeraTTSv2. | "speaker", "preset" |
| **duration scale** | Multiplier on the predicted duration; higher is slower. Replaces the legacy style knob. | "speed" (ambiguous: higher scale = slower speech) |
| **pipeline** | The RuVox text normalization pipeline (`tts-normalize` crate): numbers, units, acronyms, URLs, code, English reading, stress marks. | "normalizer", "preprocessor" |
| **profile** | A DSH profile (`~/.dsh/profiles/<name>`): the process-level bundle stack the plugin is installed into. | "environment" |
| **session** | One DSH conversation with its agent preset. | "chat" |
| **protocol** | The newline-delimited JSON request/response format on the service's stdin/stdout (`service/src/protocol.rs`). | "API", "IPC" (as a synonym for the file format) |
| **audio cache** | A derived, evictable Opus/WebM take under `<DSH_HOME>/profiles/<profile>/ru-tts-audio-cache/`, keyed by raw text and a settings fingerprint; a replay serves it without synthesis. | "recording", "history" |
| **speech dock** | The full-width speech transport registered in `conversation.input.dock`: one pinned row above the composer, outside the transcript. It opens when playback starts, stays while a take exists, and carries the answer queue. | "floating player", "overlay", "mini player" |
| **queue** | The finalized assistant answers of the viewed session, in transcript order, that the speech dock can read. The dock shows the active answer as `Answer N of M`. | "playlist", "history" |
| **encoded stream** | The growing Opus/WebM body produced by ffmpeg from the sidecar's PCM and appended to a browser media source; a completed take may be kept as an audio cache entry. | "recording", "cached audio" |
| **active take** | The one answer or document whose audio currently owns the playback slot; at most one take is audible at a time. | "current message" |
| **reading modes** | How text normalization treats non-prose: code blocks (`brief` or `full`), English (`auto`, `native`, `narrated`) and tables (`full`, `announce`, `skip`). | "speech settings", "TTS options" |
| **model voice map** | The per-model speech settings: one `default` entry plus entries keyed by the LLM model id that produced an answer, each carrying a voice and the three reading modes. | "voice presets", "per-model profiles" |
| **document** | An open `.md` or `.txt` file in the right Sidebar's text preview; the only files read-aloud offers. | "file", "page" (ambiguous: any workspace file) |
| **corner control** | The read-aloud control over a document's content, inset from its top-left corner, hidden until the preview is hovered or the control focused. | "button", "speaker" |
| **document take** | One document's read-aloud take: the whole file, or the selection it started from, spoken by the one document player. It owns the playback slot like an answer take, so at most one of them is audible. | "file player", "reader", "document message" |
| **document player** | The card pinned to the bottom edge of the right Sidebar while a document take exists; the Sidebar reserves its height so the document's end stays above it. | "preview player", "mini player", "overlay" |
| **document voice** | The voice of document takes, remembered per browser in `localStorage`; an answer take keeps its model voice map instead. | "file voice", "reader voice" |

## Invariants worth restating here

- The browser never talks to the service; it calls the plugin's routes.
- The service never talks to the network; the plugin owns downloads.
- A bundle is verified before its first session; a modified byte fails the load.
- Text kills the pipeline, not the engine: digits and `%` are not in the model
  alphabet, so the pipeline must expand them before synthesis.
