/**
 * Settings and wire vocabulary shared by the Host and browser halves.
 *
 * This module is pure: constants and types only, so both bundles can inline it.
 * @module dsh-ru-tts/settings
 */

/** Settings namespace: the profile entry id inserted by the bundle patch. */
export const RU_TTS_NAMESPACE = 'ru-tts'

/** Key of the Plugins-page configuration card: the npm package name. */
export const RU_TTS_PACKAGE_KEY = '@rutts/dsh-ru-tts'

/** Route prefix owned by this plugin on `ctx.webServer`. */
export const RU_TTS_API_PREFIX = '/api/ru-tts'

/** `GET`: engine identity, readiness, voices and the resolved bundle. */
export const RU_TTS_STATUS_PATH = `${RU_TTS_API_PREFIX}/status`

/** `POST`: forward raw PCM16 frames of one synthesis while the engine works. */
export const RU_TTS_STREAM_PATH = `${RU_TTS_API_PREFIX}/stream`

/** `POST`: forward growing Opus/WebM bytes for media-source playback. */
export const RU_TTS_STREAM_OPUS_PATH = `${RU_TTS_API_PREFIX}/stream-opus`

/** `POST`: synthesize one text into a complete WAV. */
export const RU_TTS_SYNTHESIZE_PATH = `${RU_TTS_API_PREFIX}/synthesize`

/** `GET`/`POST`/`DELETE`: bundle download status, start and cancel. */
export const RU_TTS_BUNDLE_PATH = `${RU_TTS_API_PREFIX}/bundle`

/** `POST`: remove every derived audio-cache file in this profile. */
export const RU_TTS_CACHE_CLEAR_PATH = `${RU_TTS_API_PREFIX}/cache/clear`

/** `POST`: word timings of the take that a matching request names. */
export const RU_TTS_WORD_TIMINGS_PATH = `${RU_TTS_API_PREFIX}/word-timings`
/** Blank means "resolve from environment / workspace build". */
export const DEFAULT_SERVICE_PATH = ''

/** Blank means the selected engine's data directory under `$XDG_DATA_HOME/ruvox`. */
export const DEFAULT_BUNDLE_PATH = ''

/** Blank means "inherit ORT_DYLIB_PATH". */
export const DEFAULT_ONNX_RUNTIME_PATH = ''

/** Blank means "the bundle's first voice". */
export const DEFAULT_VOICE = ''

/** Engine selection value: GigaEdge is the default engine. */
export type TtsEngine = 'gigaedge' | 'teratts'

/** Engine a fresh install and an untouched profile use. */
export const DEFAULT_ENGINE: TtsEngine = 'gigaedge'

/** Contract identity of each engine, used before the sidecar answers. */
export const ENGINE_IDS: Readonly<Record<TtsEngine, string>> = {
  gigaedge: 'gigaedge-tts',
  teratts: 'terattsv2-distilled',
}

/** RuVox release tag of each engine's bundle. */
export const ENGINE_RELEASES: Readonly<Record<TtsEngine, string>> = {
  gigaedge: 'gigaedge-models-v1',
  teratts: 'teratts-models-v1',
}

/** Voice a fresh install speaks with on each engine. */
export const ENGINE_DEFAULT_VOICES: Readonly<Record<TtsEngine, string>> = {
  gigaedge: 'voice_2',
  teratts: 'ru_m5',
}

/** Data-directory leaf of each engine under `<data>/ruvox`. */
export const ENGINE_DIRS: Readonly<Record<TtsEngine, string>> = {
  gigaedge: 'gigaedge',
  teratts: 'teratts',
}

/** Model id recorded in a GigaEdge bundle manifest. */
export const GIGAEDGE_BUNDLE_MODEL_ID = 'tts.oss.1.0.0'

/**
 * Whether an installed bundle's model id belongs to the selected engine.
 *
 * Bundle manifests do not carry the engine id: GigaEdge writes
 * `tts.oss.1.0.0`, TeraTTSv2 writes its own model id. A profile can point
 * `bundlePath` at a bundle of the other engine, so probes must not treat it as
 * the selected engine's installation. A missing or blank id is accepted for
 * legacy manifests.
 * @param engine - selected engine.
 * @param modelId - model id from the installed manifest.
 * @returns true when the bundle can serve the engine.
 */
export function bundleBelongsToEngine(engine: TtsEngine, modelId: string | undefined): boolean {
  if (modelId === undefined || modelId === '') return true
  return engine === 'gigaedge'
    ? modelId === GIGAEDGE_BUNDLE_MODEL_ID
    : modelId !== GIGAEDGE_BUNDLE_MODEL_ID
}

/** Narrow a stored value onto a known engine; unknown values use the default. */
export function normalizeEngine(value: string | undefined): TtsEngine {
  return value === 'teratts' ? 'teratts' : DEFAULT_ENGINE
}

/** Default fenced-code reading mode. */
export const DEFAULT_CODE_BLOCK_MODE = 'brief'

/** Default English prose reading mode. */
export const DEFAULT_ENGLISH_READING = 'auto'

/** Default Markdown table reading mode. */
export const DEFAULT_TABLE_MODE = 'announce'

/** JSON dictionary text; blank means no user pronunciation overrides. */
export { DEFAULT_DICTIONARY } from './dictionary.ts'


/** Default character budget for one synthesis. */
export const DEFAULT_MAX_CHARS = 4000

/**
 * Character budget for one document read: a whole file is spoken, so the
 * reply budget does not apply; this bound only keeps one request finite.
 */
export const DOCUMENT_MAX_CHARS = 200_000

/** Default round-trip timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 120_000

/** Default access-age limit for cached takes, in days. */
export const DEFAULT_CACHE_MAX_AGE_DAYS = 30

/** Default byte budget for cached takes: 500 MiB. */
export const DEFAULT_CACHE_MAX_BYTES = 500 * 1024 * 1024
/** Sample sentence spoken by the settings card's audition action. */
export const AUDITION_TEXT = 'Привет! Это проверка локального синтеза речи.'

/** Settings fields projected into the configuration card. */
export interface TtsSettings {
  servicePath?: string | undefined
  /** Engine selection (`gigaedge` or `teratts`); blank means the default. */
  engine?: string | undefined
  bundlePath?: string | undefined
  onnxRuntimePath?: string | undefined
  voice?: string | undefined
  codeBlockMode?: string | undefined
  englishReading?: string | undefined
  tableMode?: string | undefined
  /** Model voice map as compact JSON; the card edits it as a list. */
  modelVoiceMap?: string | undefined
  /** JSON array of pronunciation entries; blank means no overrides. */
  dictionary?: string | undefined
  maxChars?: number | undefined
  timeoutMs?: number | undefined
  bundleUrl?: string | undefined
  /** Release base URL for the optional accent component. */
  accentUrl?: string | undefined
  /** Accent variant to install: int8 or fp32. */
  accentVariant?: string | undefined
  /** Access-age limit for cached takes, in days. */
  cacheMaxAgeDays?: number | undefined
  /** Byte budget for cached takes. */
  cacheMaxBytes?: number | undefined
}


/** One voice reported by the service. */
export interface TtsVoice {
  id: string
  language: string
}

/** On-disk usage of the profile's derived audio takes. */
export interface CacheStats {
  files: number
  bytes: number
}

/** Answer of `GET /api/ru-tts/status`; safe to render verbatim. */
export interface TtsStatusView {
  ready: boolean
  /** The Host reached the sidecar and got a description. */
  available: boolean
  /** `manifest.json` exists at the resolved bundle path. */
  bundleInstalled: boolean
  engine: string
  bundlePath: string
  voices: TtsVoice[]
  voice: string
  detail: string | null
  cache: CacheStats
}

/** Stable error codes published by this plugin's routes. */
export type TtsErrorCode =
  | 'bad-request'
  | 'not-configured'
  | 'service-not-found'
  | 'bundle-missing'
  | 'engine-failed'
  | 'encoder-missing'
  | 'encoder-failed'

  | 'voice-unknown'

  | 'text-invalid'
  | 'timeout'
  | 'cancelled'
  | 'unsupported'
  | 'bundle-source-invalid'
  | 'bundle-manifest-invalid'
  | 'bundle-component-mismatch'
  | 'bundle-variant-invalid'
  | 'bundle-download-failed'
  | 'bundle-integrity-failed'
  | 'bundle-disk-space'
  | 'bundle-busy'
  | 'cache-failed'
  | 'internal'

export interface TtsErrorBody {
  error: {
    code: TtsErrorCode
    message: string
  }
}

/** How a request declares the markup form of its text. */
export type SpeechTextFormat = 'markdown' | 'text'

/** Which character budget a request is measured against. */
export type SpeechBudget = 'reply' | 'document'

/** JSON body accepted by the synthesis route. */
export interface TtsSynthesizeRequest {
  text: string
  voice?: string | undefined
  /** LLM model id that produced the answer; the Host resolves its map entry. */
  model?: string | undefined
  /** Markup form of `text`; `markdown` when omitted. */
  format?: SpeechTextFormat | undefined
  /** Budget `text` is clamped to; `reply` when omitted. */
  budget?: SpeechBudget | undefined
}
