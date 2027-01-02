/**
 * Host-side engine layer: settings → sidecar requests → stable error codes.
 *
 * The engine itself lives in the sidecar. This module resolves paths and
 * budgets, prepares the text, picks the voice and maps failures onto the
 * vocabulary the Web routes publish.
 * @module dsh-ru-tts/tts
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { prepareSpeechText } from './normalize.ts'
import { chunkSpeech, WARMUP_MAX_CHARS } from './speech-chunks.ts'
import { parseDictionaryConfig } from './dictionary.ts'
import type { DictionaryEntry } from './dictionary.ts'
import {
  DEFAULT_ENGINE, DEFAULT_MAX_CHARS, DEFAULT_TIMEOUT_MS, ENGINE_DEFAULT_VOICES, ENGINE_IDS,
  normalizeEngine,
} from './settings.ts'
import type {
  SpeechBudget, SpeechTextFormat, TtsEngine, TtsErrorCode, TtsSettings, TtsStatusView,
} from './settings.ts'
import type { CodeBlockMode, TableMode } from './normalize.ts'
import { effectiveVoice, parseModelVoiceMap, resolveSpeechSettings } from './model-voice-map.ts'
import type { ModelVoiceMap } from './model-voice-map.ts'
import { completeTakeTimings } from './word-timings.ts'
import type { TakeTimings, WordTiming } from './word-timings.ts'

import {
  getServiceClient, resolveBundlePath, resolveServicePath, ServiceError,
  type DescribeResult, type ServiceClient,
} from './service.ts'

/** Engine identity of the default engine, used while the sidecar is cold. */
export const ENGINE_NAME = ENGINE_IDS[DEFAULT_ENGINE]

/** A failure with a stable code the browser can map to copy. */
export class TtsError extends Error {
  constructor(
    readonly code: TtsErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'TtsError'
  }
}

/** A fully resolved engine configuration. */
export interface TtsEngineConfig {
  /** Selected engine; the sidecar starts with this choice. */
  engine: TtsEngine
  servicePath: string
  bundlePath: string
  onnxRuntimePath: string
  voice: string
  maxChars: number
  timeoutMs: number
  codeBlockMode: CodeBlockMode
  englishReading: string
  tableMode: TableMode
  /** Per-model speech settings, with the `default` fallback entry. */
  modelVoiceMap?: ModelVoiceMap | undefined
  /** User pronunciation overrides parsed from the settings JSON. */
  dictionary?: DictionaryEntry[] | undefined
}

/** Effective settings of one answer, after its model id was resolved. */
interface EffectiveSpeech {
  voice: string
  codeBlockMode?: CodeBlockMode | undefined
  englishReading?: string | undefined
  tableMode?: TableMode | undefined
}

/** Resolve one request's speech settings; hand-made legacy configs stay untouched. */
function speechFor(config: TtsEngineConfig, model?: string): EffectiveSpeech {
  if (config.modelVoiceMap === undefined) {
    return {
      voice: config.voice,
      codeBlockMode: config.codeBlockMode as CodeBlockMode | undefined,
      englishReading: config.englishReading,
      tableMode: config.tableMode as TableMode | undefined,
    }
  }
  return resolveSpeechSettings(config.modelVoiceMap, model)
}

/** Wire options shared by the WAV and both streaming paths. */
function synthesisOptions(config: TtsEngineConfig, speech: EffectiveSpeech) {
  return {
    // RuVox names the full code-block mode "read"; the UI calls it "full".
    codeBlockMode: speech.codeBlockMode === undefined
      ? undefined
      : speech.codeBlockMode === 'full' ? 'read' : 'brief',
    englishReading: speech.englishReading,
    ...(config.dictionary === undefined || config.dictionary.length === 0
      ? {}
      : { dictionary: config.dictionary }),
  }
}


/** One synthesis request as accepted by the routes and the tool. */
export interface TtsSynthesis {
  text: string
  voice?: string | undefined
  /** LLM model id that produced the answer; selects its map entry. */
  model?: string | undefined
  /** Markup form of `text`; `markdown` when omitted. */
  format?: SpeechTextFormat | undefined
  /** Character budget `text` is clamped to; `reply` when omitted. */
  budget?: SpeechBudget | undefined
}

/**
 * Read one synthesis request from a route body. Every route accepts the same
 * fields, so this is the only place their names and their validation live.
 * @param body - parsed JSON body of the request.
 * @returns the request the engine layer consumes.
 */
export function readSynthesisRequest(body: { readonly [key: string]: unknown }): TtsSynthesis {
  const text = body.text
  if (typeof text !== 'string' || text.trim() === '') {
    throw new TtsError('bad-request', 'A non-empty `text` string is required.')
  }
  const voice = typeof body.voice === 'string' ? body.voice : undefined
  const model = typeof body.model === 'string' && body.model.trim() !== '' ? body.model.trim() : undefined
  return {
    text,
    ...(voice === undefined ? {} : { voice }),
    ...(model === undefined ? {} : { model }),
    format: declaredFormat(body.format),
    budget: declaredBudget(body.budget),
  }
}

/** @returns the declared text format, or undefined for the default. */
function declaredFormat(value: unknown): SpeechTextFormat | undefined {
  if (value === undefined) return undefined
  if (value === 'markdown' || value === 'text') return value
  throw new TtsError('bad-request', '`format` must be "markdown" or "text".')
}

/** @returns the declared budget, or undefined for the default. */
function declaredBudget(value: unknown): SpeechBudget | undefined {
  if (value === undefined) return undefined
  if (value === 'reply' || value === 'document') return value
  throw new TtsError('bad-request', '`budget` must be "reply" or "document".')
}

/** Injection seam for tests; production uses the shared sidecar client. */
export interface TtsEngineDeps {
  client?: EngineClient | undefined
}

/** The minimal client surface the engine layer uses. */
export type EngineClient = Pick<ServiceClient, 'describe' | 'warmup' | 'synthesize'>

/** Client surface needed to forward PCM frames while the engine works. */
export type StreamingEngineClient = EngineClient & Pick<ServiceClient, 'synthesizeStream'>

/** Injection seam for a streamed synthesis. */
export interface StreamEngineDeps extends TtsEngineDeps {
  client?: StreamingEngineClient | undefined
  signal?: AbortSignal | undefined
  /**
   * Receives cumulative word timings as each chunk finishes. Partial updates
   * carry `complete: false`; the final call carries `complete: true`.
   */
  onTimings?: ((timings: TakeTimings) => void) | undefined
}

/** One completed streamed synthesis. */
export interface StreamedSpeech {
  voice: string
  durationSec: number
  /** Exact text the sidecar synthesized, after markdown stripping and clamp. */
  text: string
  /** Word timings of the same audio; empty when the engine reported none. */
  words: WordTiming[]
}

/**
 * Resolve a settings section into a fully defaulted engine configuration.
 * Explicit paths win even when the file is absent; non-positive budgets fall
 * back to defaults.
 */
export function resolveEngineConfig(section: TtsSettings): TtsEngineConfig {
  const positive = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? Math.floor(value)
      : fallback
  const engine = normalizeEngine(section.engine)
  const modelVoiceMap = parseModelVoiceMap(
    section.modelVoiceMap, section, ENGINE_DEFAULT_VOICES[engine],
  )
  return {
    engine,
    servicePath: resolveServicePath(section.servicePath ?? ''),
    bundlePath: resolveBundlePath(section.bundlePath ?? '', engine),
    onnxRuntimePath: (section.onnxRuntimePath ?? '').trim(),
    voice: modelVoiceMap.default.voice,
    maxChars: positive(section.maxChars, DEFAULT_MAX_CHARS),
    timeoutMs: positive(section.timeoutMs, DEFAULT_TIMEOUT_MS),
    codeBlockMode: modelVoiceMap.default.codeBlockMode as CodeBlockMode,
    englishReading: modelVoiceMap.default.englishReading,
    tableMode: modelVoiceMap.default.tableMode as TableMode,
    modelVoiceMap,
    dictionary: parseDictionaryConfig(section.dictionary ?? ''),
  }

}

function clientFor(config: TtsEngineConfig): ServiceClient {
  return getServiceClient({
    binary: config.servicePath,
    bundleDir: config.bundlePath,
    engine: config.engine,
    onnxRuntimePath: config.onnxRuntimePath,
    timeoutMs: config.timeoutMs,
  })
}

function statusView(described: DescribeResult, config: TtsEngineConfig): TtsStatusView {
  return {
    ready: described.ready,
    available: true,
    bundleInstalled: existsSync(join(config.bundlePath, 'manifest.json')),
    engine: described.engine === '' ? ENGINE_IDS[config.engine] : described.engine,
    bundlePath: config.bundlePath,
    voices: described.voices,
    voice: effectiveVoice(described.voices.map(voice => voice.id), config.voice, config.engine),
    detail: described.detail,
    cache: { files: 0, bytes: 0 },
  }
}

/**
 * Read the engine's identity and readiness. This never loads the model: a
 * cold sidecar answers `ready: false` and the first synthesis pays the load.
 * A sidecar that cannot start is reported as a 200 view with a detail string.
 */
export async function engineStatus(config: TtsEngineConfig, deps: TtsEngineDeps = {}): Promise<TtsStatusView> {
  const client: EngineClient = deps.client ?? clientFor(config)
  try {
    return statusView(await client.describe(), config)
  } catch (error) {
    return {
      ready: false,
      available: false,
      bundleInstalled: existsSync(join(config.bundlePath, 'manifest.json')),
      engine: ENGINE_IDS[config.engine],
      bundlePath: config.bundlePath,
      voices: [],
      voice: config.voice,
      detail: error instanceof Error ? error.message : String(error),
      cache: { files: 0, bytes: 0 },
    }
  }
}
/**
 * Read the engine's identity and ffmpeg path without loading the model.
 * @param config - resolved engine settings.
 * @param deps - optional client override.
 * @returns the raw service description.
 */
export async function engineDescription(
  config: TtsEngineConfig,
  deps: TtsEngineDeps = {},
): Promise<DescribeResult> {
  const client: EngineClient = deps.client ?? clientFor(config)
  try {
    return await client.describe()
  } catch (error) {
    throw toTtsError(error)
  }
}

/**
 * Read the engine's identity and readiness. This never loads the model: a

 * Synthesize one text into a complete WAV.
 *
 * Markdown is stripped and the result is clamped to the configured budget: a
 * long answer speaks its opening rather than being refused. Blank speech is
 * refused before the sidecar is contacted.
 */
export async function synthesizeSpeech(
  config: TtsEngineConfig,
  request: TtsSynthesis,
  deps: TtsEngineDeps = {},
): Promise<Uint8Array> {
  // A whole document does not fit one WAV request: the sidecar would hold a
  // single job past its deadline and the answer is unplayable in memory anyway.
  // Document takes stream instead; see `synthesizeSpeechStream`.
  if (request.budget === 'document') {
    throw new TtsError('bad-request', 'The document budget streams; the one-shot route speaks replies.')
  }
  const speech = speechFor(config, request.model)
  const speakable = prepareSpeechText(request.text ?? '', {
    format: request.format,
    budget: request.budget,
    maxChars: config.maxChars,
    codeBlockMode: speech.codeBlockMode,
    tableMode: speech.tableMode,
  })

  if (speakable === '') {
    throw new TtsError('bad-request', 'The message carries no speakable text.')
  }
  const client: EngineClient = deps.client ?? clientFor(config)
  try {
    const voice = await resolveVoice(client, speech.voice, request.voice, config.engine)
    return (await client.synthesize({ text: speakable, voice, ...synthesisOptions(config, speech) })).wav

  } catch (error) {
    throw toTtsError(error)
  }
}

/**
 * Read the engine's output sample rate before a stream writes its headers.
 * This is a `describe` call: it never loads the model.
 */
export async function engineSampleRate(
  config: TtsEngineConfig,
  deps: TtsEngineDeps = {},
): Promise<number> {
  const client: EngineClient = deps.client ?? clientFor(config)
  try {
    return (await client.describe()).sampleRate
  } catch (error) {
    throw toTtsError(error)
  }
}

/**
 * Synthesize one text, handing every PCM16 frame to `consume` while the
 * engine is still producing it. Markdown stripping, clamping and voice
 * selection are shared with the WAV path, so both speak the same words.
 */
export async function synthesizeSpeechStream(
  config: TtsEngineConfig,
  request: TtsSynthesis,
  consume: (chunk: Uint8Array) => void,
  deps: StreamEngineDeps = {},
): Promise<StreamedSpeech> {
  const speech = speechFor(config, request.model)
  const speakable = prepareSpeechText(request.text ?? '', {
    format: request.format,
    budget: request.budget,
    maxChars: config.maxChars,
    codeBlockMode: speech.codeBlockMode,
    tableMode: speech.tableMode,
  })

  if (speakable === '') {
    throw new TtsError('bad-request', 'The message carries no speakable text.')
  }
  const client: StreamingEngineClient = deps.client ?? clientFor(config)
  try {
    const voice = await resolveVoice(client, speech.voice, request.voice, config.engine)
    // One sidecar request per chunk: the worker runs one job at a time and
    // every request carries a deadline, so a whole document cannot travel as a
    // single synthesis. The frames still stream through one player, in order,
    // and each chunk's word timings shift onto the whole text's clock.
    const options = synthesisOptions(config, speech)
    let durationSec = 0
    let startChar = 0
    const words: WordTiming[] = []
    const progress = deps.onTimings
    for (const chunk of chunkSpeech(speakable, config.maxChars, WARMUP_MAX_CHARS)) {
      const answer = await client.synthesizeStream(
        { text: chunk, voice, ...options }, consume, deps.signal,
      )
      // Older engine clients and test doubles omit `words`; a take without them
      // simply has no highlight, never a crash mid-response.
      let added = false
      for (const word of Array.isArray(answer.words) ? answer.words : []) {
        words.push({
          start: word.start + durationSec,
          end: word.end + durationSec,
          startChar: word.startChar + startChar,
          endChar: word.endChar + startChar,
        })
        added = true
      }
      durationSec += answer.durationSec
      startChar += chunk.length
      // Words arrive chunk by chunk: a snapshot with its own array lets the
      // painter follow the take while later chunks are still synthesizing.
      if (progress !== undefined && added) {
        progress({ text: speakable, words: [...words], complete: false })
      }
    }
    progress?.(completeTakeTimings(speakable, words))

    return { voice, durationSec, text: speakable, words }
  } catch (error) {
    throw toTtsError(error)
  }
}

/**
 * Request voice wins verbatim. Otherwise the configured voice is used when the
 * bundle offers it; a voice the selected engine does not offer falls back to
 * that engine's default and then to the bundle's first voice. A cold service
 * has no voices yet, so warmup loads the bundle before the fallback is decided.
 */
async function resolveVoice(
  client: EngineClient,
  configured: string,
  requested: string | undefined,
  engine: TtsEngine,
): Promise<string> {
  const override = (requested ?? '').trim()
  if (override !== '') return override
  let described = await client.describe()
  let voices = described.voices
  if (voices.length === 0) {
    described = await client.warmup()
    voices = described.voices
  }
  const offered = voices.map(voice => voice.id)
  if (offered.length === 0) {
    throw new TtsError(
      'not-configured',
      described.detail ?? 'The model bundle lists no voices.',
    )
  }
  return effectiveVoice(offered, configured, engine)
}

/** Map a client failure onto the route's stable code. */
function toTtsError(error: unknown): TtsError {
  if (error instanceof TtsError) return error
  if (error instanceof ServiceError) {
    return new TtsError(
      error.code === 'shutting-down' ? 'service-not-found' : error.code,
      error.message,
      error.cause,
    )
  }
  return new TtsError('engine-failed', error instanceof Error ? error.message : String(error), error)
}

/** HTTP status of one published error code. */
export function statusFor(code: TtsErrorCode): number {
  switch (code) {
    case 'bad-request':
    case 'text-invalid':
    case 'voice-unknown':
      return 400
    case 'not-configured':
    case 'bundle-missing':
    case 'service-not-found':
    case 'encoder-missing':
      return 503

    case 'timeout':
      return 504
    default:
      return 502
  }
}
