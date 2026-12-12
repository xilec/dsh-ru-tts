/**
 * The cache key of one synthesis request.
 *
 * The encoded route and the timings side channel must agree on the key of a
 * take, so the fingerprint is built here once instead of in each route. The
 * shape is exactly the pre-existing one: raw request text plus a canonical
 * fingerprint of every setting that changes the audio.
 * @module dsh-ru-tts/take-key
 */

import { cacheKeyFor, fingerprintFor, readBundleIdentity } from './audio-cache.ts'
import type { BundleIdentity } from './audio-cache.ts'
import { parseModelVoiceMap, resolveSpeechSettings } from './model-voice-map.ts'
import type { TtsEngineConfig, TtsSynthesis } from './tts.ts'

/** One request's take identity when the bundle makes it cacheable. */
export interface TakeKey {
  /** `<textHash>-<settingsHash>.webm`. */
  key: string
  /** Bundle identity that answered the fingerprint. */
  identity: BundleIdentity
}

/**
 * Resolve the cache key of one synthesis request.
 * @param engine - resolved engine configuration.
 * @param request - text, optional voice override and answer model.
 * @returns the key, or null when the bundle identity is unavailable.
 */
export async function takeKeyFor(
  engine: TtsEngineConfig,
  request: TtsSynthesis,
): Promise<TakeKey | null> {
  const identity = await readBundleIdentity(engine.bundlePath)
  if (identity === undefined) return null
  const speech = resolveSpeechSettings(
    engine.modelVoiceMap ?? parseModelVoiceMap('', engine), request.model,
  )
  const override = (request.voice ?? '').trim()
  // The markup form and budget change the spoken text, so they key the take.
  const key = cacheKeyFor(request.text, fingerprintFor({
    engine: engine.engine,
    voice: override || speech.voice || engine.voice,
    model: request.model ?? '',
    format: request.format ?? 'markdown',
    budget: request.budget ?? 'reply',
    maxChars: String(engine.maxChars ?? ''),
    codeBlockMode: speech.codeBlockMode,
    tableMode: speech.tableMode,
    englishReading: speech.englishReading,
    dictionary: engine.dictionary ?? [],
    bundle: identity,
  }))
  return { key, identity }
}
