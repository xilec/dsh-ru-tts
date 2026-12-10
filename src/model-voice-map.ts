/**
 * Per-model speech settings: which voice and reading modes each LLM model's
 * answers are spoken with.
 *
 * The DSH settings form only stores text and numbers, so the whole map rides
 * one JSON string in the plugin's settings section. This module is the single
 * parser, serializer and resolver for that string; both bundles inline it, so
 * it must stay pure (no Node or DOM APIs). The Host resolves an answer's model
 * against the parsed map on every synthesis, and the configuration card edits
 * the same map through it.
 *
 * Shape of the stored document:
 *
 * ```json
 * {
 *   "default": { "voice": "ru_m5", "codeBlockMode": "brief",
 *                "englishReading": "auto", "tableMode": "announce" },
 *   "models": { "<model id>": { "voice": "…", "codeBlockMode": "…",
 *                              "englishReading": "…", "tableMode": "…" } }
 * }
 * ```
 * @module dsh-ru-tts/model-voice-map
 */

import {
  DEFAULT_CODE_BLOCK_MODE, DEFAULT_ENGINE, DEFAULT_ENGLISH_READING, DEFAULT_TABLE_MODE,
  ENGINE_DEFAULT_VOICES, normalizeEngine,
} from './settings.ts'
import type { TtsEngine, TtsSettings } from './settings.ts'
import type { CodeBlockMode, TableMode } from './normalize.ts'

/** How Latin prose is read by the normalization pipeline. */
type EnglishReading = 'auto' | 'native' | 'narrated'

/** Map key of the fallback entry every unknown model resolves to. */
export const MODEL_MAP_DEFAULT_KEY = 'default'

/** Voice a fresh install speaks with when no engine is given. */
export const DEFAULT_MODEL_VOICE = ENGINE_DEFAULT_VOICES[DEFAULT_ENGINE]

/** One complete entry of the model voice map. */
export interface ModelSpeechSettings {
  /** Voice id; empty asks the engine for the bundle's first voice. */
  voice: string
  /** Code block narration mode (`brief` or `full`). */
  codeBlockMode: string
  /** English reading preference (`auto`, `native` or `narrated`). */
  englishReading: string
  /** Markdown table mode (`full`, `announce` or `skip`). */
  tableMode: string
}

/** The model voice map: one fallback entry plus per-model overrides. */
export interface ModelVoiceMap {
  /** Entry every model without its own entry resolves to. */
  default: ModelSpeechSettings
  /** Entries keyed by the LLM model id that produced the answer. */
  models: Record<string, ModelSpeechSettings>
}

/** Speech settings after validation, ready for one synthesis. */
export interface ResolvedSpeechSettings {
  /** Voice id; empty uses the bundle's first voice. */
  voice: string
  /** Validated code block narration mode. */
  codeBlockMode: CodeBlockMode
  /** Validated English reading preference. */
  englishReading: EnglishReading
  /** Validated Markdown table mode. */
  tableMode: TableMode
}

/** Raw fields a stored entry, or the legacy top-level settings, may carry. */
export interface SpeechSettingsInput {
  /** Voice id; blank wins the product default. */
  voice?: string | undefined
  /** Code block narration mode. */
  codeBlockMode?: string | undefined
  /** English reading preference. */
  englishReading?: string | undefined
  /** Markdown table mode. */
  tableMode?: string | undefined
}

/** One parsed stored document and whether its JSON shape was acceptable. */
interface MapDocument {
  /** Parsed top-level object, or undefined when the text is unset or invalid. */
  document: Record<string, unknown> | undefined
  /** False when the text is not a JSON object of the expected shape. */
  valid: boolean
}

/**
 * @param value - raw value.
 * @returns whether it is a plain JSON object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param value - raw mode string.
 * @returns whether it names a code block narration mode.
 */
function isCodeBlockMode(value: string | undefined): value is CodeBlockMode {
  return value === 'brief' || value === 'full'
}

/**
 * @param value - raw mode string.
 * @returns whether it names an English reading preference.
 */
function isEnglishReading(value: string | undefined): value is EnglishReading {
  return value === 'auto' || value === 'native' || value === 'narrated'
}

/**
 * @param value - raw mode string.
 * @returns whether it names a Markdown table mode.
 */
function isTableMode(value: string | undefined): value is TableMode {
  return value === 'full' || value === 'announce' || value === 'skip'
}

/**
 * Validate a stored mode string, falling back when it is unknown.
 * @param value - raw stored value.
 * @param fallback - mode a missing or unknown value inherits.
 * @param accept - type guard for the field's accepted values.
 * @returns the mode to store.
 */
function storedMode<T extends string>(
  value: unknown,
  fallback: T,
  accept: (candidate: string | undefined) => candidate is T,
): T {
  return typeof value === 'string' && accept(value) ? value : fallback
}

/**
 * Coerce a raw JSON entry into a complete entry.
 * @param raw - raw JSON value of the entry.
 * @param fallback - settings a missing or invalid field inherits.
 * @returns the complete entry.
 */
function normalizeEntry(raw: unknown, fallback: ModelSpeechSettings): ModelSpeechSettings {
  const source = isRecord(raw) ? raw : {}
  return {
    voice: typeof source.voice === 'string' ? source.voice.trim() : fallback.voice,
    codeBlockMode: storedMode(source.codeBlockMode, fallback.codeBlockMode, isCodeBlockMode),
    englishReading: storedMode(source.englishReading, fallback.englishReading, isEnglishReading),
    tableMode: storedMode(source.tableMode, fallback.tableMode, isTableMode),
  }
}

/**
 * Turn the legacy top-level settings into the map's fallback entry.
 *
 * An install that predates the map keeps its configured voice and modes; a
 * blank or unknown value falls back to the product default (`ru_m5` voice).
 * @param legacy - top-level settings the old form wrote.
 * @returns the fallback entry.
 */
function legacyEntry(
  legacy: SpeechSettingsInput,
  defaultVoice: string = DEFAULT_MODEL_VOICE,
): ModelSpeechSettings {
  const voice = (legacy.voice ?? '').trim()
  return {
    voice: voice === '' ? defaultVoice : voice,
    // Older builds accepted the RuVox `read` spelling next to the UI's `full`.
    codeBlockMode: legacy.codeBlockMode === 'read'
      ? 'full'
      : storedMode(legacy.codeBlockMode, DEFAULT_CODE_BLOCK_MODE, isCodeBlockMode),
    englishReading: storedMode(legacy.englishReading, DEFAULT_ENGLISH_READING, isEnglishReading),
    tableMode: storedMode(legacy.tableMode, DEFAULT_TABLE_MODE, isTableMode),
  }
}

/**
 * Parse the stored text into a document and report whether it is acceptable.
 * @param raw - stored JSON text; blank means "the operator never saved one".
 * @returns the parsed object (when valid) and the validity flag.
 */
function readDocument(raw: string | undefined): MapDocument {
  const text = (raw ?? '').trim()
  if (text === '') return { document: undefined, valid: true }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { document: undefined, valid: false }
  }
  if (!isRecord(parsed)) return { document: undefined, valid: false }
  if (parsed.default !== undefined && !isRecord(parsed.default)) return { document: undefined, valid: false }
  if (parsed.models !== undefined && !isRecord(parsed.models)) return { document: undefined, valid: false }
  return { document: parsed, valid: true }
}

/**
 * Parse the stored JSON string into a complete, validated map.
 *
 * A blank or invalid document yields the legacy-derived fallback map instead
 * of failing: a broken hand edit must never silence the engine. Per-model
 * entries inherit every field they omit from the fallback entry, and unknown
 * mode strings fall back to the product defaults.
 * @param raw - stored JSON text from the settings section.
 * @param legacy - top-level settings the old form wrote, used when the map is empty.
 * @returns the complete map with the `default` entry present.
 */
export function parseModelVoiceMap(
  raw: string | undefined,
  legacy: SpeechSettingsInput = {},
  defaultVoice: string = DEFAULT_MODEL_VOICE,
): ModelVoiceMap {
  const { document } = readDocument(raw)
  const fallback = legacyEntry(legacy, defaultVoice)
  const defaultEntry = normalizeEntry(document?.default, fallback)
  const models: Record<string, ModelSpeechSettings> = {}
  const storedModels = document?.models
  if (isRecord(storedModels)) {
    for (const [key, value] of Object.entries(storedModels)) {
      const id = key.trim()
      if (id === '' || id === MODEL_MAP_DEFAULT_KEY) continue
      if (!isRecord(value)) continue
      models[id] = normalizeEntry(value, defaultEntry)
    }
  }
  return { default: defaultEntry, models }
}

/**
 * @param raw - stored JSON text from the settings section.
 * @returns whether the text is unset or a document of the expected shape.
 */
export function modelVoiceMapIsValid(raw: string | undefined): boolean {
  return readDocument(raw).valid
}

/**
 * Serialize a map into the compact JSON string the settings section stores.
 * @param map - map to store.
 * @returns the compact JSON text with a fixed field order.
 */
export function serializeModelVoiceMap(map: ModelVoiceMap): string {
  const models: Record<string, ModelSpeechSettings> = {}
  for (const [id, entry] of Object.entries(map.models)) models[id] = orderedEntry(entry)
  return JSON.stringify({ default: orderedEntry(map.default), models })
}

/**
 * @param entry - complete entry.
 * @returns the same values in the storage field order.
 */
function orderedEntry(entry: ModelSpeechSettings): ModelSpeechSettings {
  return {
    voice: entry.voice,
    codeBlockMode: entry.codeBlockMode,
    englishReading: entry.englishReading,
    tableMode: entry.tableMode,
  }
}

/**
 * Resolve one entry by model id, falling back to the `default` entry.
 * @param map - parsed model voice map.
 * @param model - LLM model id that produced the answer, when known.
 * @returns the entry to speak with.
 */
export function modelEntryFor(map: ModelVoiceMap, model?: string | undefined): ModelSpeechSettings {
  const id = (model ?? '').trim()
  if (id === '' || id === MODEL_MAP_DEFAULT_KEY) return map.default
  return map.models[id] ?? map.default
}

/**
 * Voice of a saved map entry, for the card's audition.
 *
 * The card stages edits in a separate form model, so audition must read the
 * section the Host already accepted: a staged voice is not audible until Save.
 * @param section - accepted settings section, or undefined before the first save.
 * @param model - selected model id, or the default key.
 * @returns the saved voice, or blank when nothing has been saved yet.
 */
export function savedVoiceFor(section: TtsSettings | undefined, model?: string): string {
  if (section === undefined) return ''
  const defaultVoice = ENGINE_DEFAULT_VOICES[normalizeEngine(section.engine)]
  return modelEntryFor(parseModelVoiceMap(section.modelVoiceMap, section, defaultVoice), model).voice
}

/**
 * Voice one engine can actually speak: the configured id when its bundle
 * offers it, else the engine's default voice, else the bundle's first voice.
 * A configured voice the bundle does not offer is never returned as effective.
 * @param offered - voice ids the selected bundle lists.
 * @param configured - voice id from the settings or a request.
 * @param engine - selected engine.
 * @returns the effective voice; the configured value stays when nothing is
 *   offered, so a caller can still surface it as unavailable.
 */
export function effectiveVoice(
  offered: readonly string[],
  configured: string,
  engine: TtsEngine,
): string {
  if (configured !== '' && offered.includes(configured)) return configured
  const preferred = ENGINE_DEFAULT_VOICES[engine]
  if (offered.includes(preferred)) return preferred
  return offered[0] ?? configured
}

/**
 * Resolve one synthesis's speech settings for an answer's model.
 * @param map - parsed model voice map.
 * @param model - LLM model id that produced the answer, when known.
 * @returns the validated settings for that synthesis.
 */
export function resolveSpeechSettings(map: ModelVoiceMap, model?: string | undefined): ResolvedSpeechSettings {
  const entry = modelEntryFor(map, model)
  const merged = normalizeEntry(entry, map.default)
  return {
    voice: merged.voice,
    codeBlockMode: isCodeBlockMode(merged.codeBlockMode) ? merged.codeBlockMode : DEFAULT_CODE_BLOCK_MODE,
    englishReading: isEnglishReading(merged.englishReading) ? merged.englishReading : DEFAULT_ENGLISH_READING,
    tableMode: isTableMode(merged.tableMode) ? merged.tableMode : DEFAULT_TABLE_MODE,
  }
}

/**
 * Add one model entry that starts as a copy of the `default` entry.
 *
 * An id that already has an entry (or is blank / the reserved `default` key)
 * leaves the map unchanged, so adding twice never overwrites the operator's
 * tuning.
 * @param map - current map.
 * @param model - model id to add.
 * @returns a new map, or the same map when the id cannot be added.
 */
export function addModelEntry(map: ModelVoiceMap, model: string): ModelVoiceMap {
  const id = model.trim()
  if (id === '' || id === MODEL_MAP_DEFAULT_KEY || map.models[id] !== undefined) return map
  return { default: map.default, models: { ...map.models, [id]: { ...map.default } } }
}

/**
 * Remove one model entry; the `default` entry is never removable.
 * @param map - current map.
 * @param model - model id to remove.
 * @returns a new map, or the same map when the id is absent or reserved.
 */
export function removeModelEntry(map: ModelVoiceMap, model: string): ModelVoiceMap {
  const id = model.trim()
  if (id === '' || id === MODEL_MAP_DEFAULT_KEY || map.models[id] === undefined) return map
  const models = { ...map.models }
  delete models[id]
  return { default: map.default, models }
}
