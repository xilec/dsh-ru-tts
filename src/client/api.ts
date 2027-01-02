/**
 * Browser → Host route calls. The page sends text and receives WAV bytes;
 * stable failure codes arrive as JSON on non-2xx answers.
 * @module dsh-ru-tts/client/api
 */

import {
  RU_TTS_BUNDLE_PATH, RU_TTS_CACHE_CLEAR_PATH, RU_TTS_STATUS_PATH,
  RU_TTS_STREAM_OPUS_PATH, RU_TTS_STREAM_PATH, RU_TTS_SYNTHESIZE_PATH, RU_TTS_WORD_TIMINGS_PATH,
} from '../settings.ts'

import type { CacheStats, TtsErrorCode, TtsStatusView, TtsSynthesizeRequest } from '../settings.ts'
import { parseTakeTimings } from '../word-timings.ts'
import type { TakeTimings } from '../word-timings.ts'

/** A route failure carrying the Host's stable code. */
export class TtsClientError extends Error {
  constructor(readonly code: TtsErrorCode | 'generic', message: string) {
    super(message)
    this.name = 'TtsClientError'
  }
}

/** Decode a JSON error body, falling back to the HTTP status. */
async function failure(response: Response, verb: string): Promise<TtsClientError> {
  try {
    const body = await response.json() as { error?: { code?: unknown; message?: unknown } }
    const code = typeof body.error?.code === 'string' ? body.error.code as TtsErrorCode : 'generic'
    const message = typeof body.error?.message === 'string'
      ? body.error.message
      : `${verb} failed with HTTP ${response.status}`
    return new TtsClientError(code, message)
  } catch {
    return new TtsClientError('generic', `${verb} failed with HTTP ${response.status}`)
  }
}

/** Read the engine status mirror without loading the model. */
export async function fetchTtsStatus(): Promise<TtsStatusView> {
  const response = await fetch(RU_TTS_STATUS_PATH, { method: 'GET', cache: 'no-store' })
  if (!response.ok) throw await failure(response, 'status')
  return await response.json() as TtsStatusView
}

/** Delete every derived cache file in the active profile. */
export async function clearAudioCache(): Promise<CacheStats> {
  let response: Response
  try {
    response = await fetch(RU_TTS_CACHE_CLEAR_PATH, { method: 'POST', cache: 'no-store' })
  } catch (error) {
    throw new TtsClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (response.ok) return await response.json() as CacheStats
  throw await failure(response, 'cache clear')
}

/** Synthesize one text into a WAV blob. */
export async function requestSpeech(request: TtsSynthesizeRequest): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(RU_TTS_SYNTHESIZE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
  } catch (error) {
    throw new TtsClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (response.ok) return await response.blob()
  throw await failure(response, 'synthesize')
}

/**
 * One open streaming synthesis returned by the Host.
 */
export interface SpeechStream {
  /** Output rate from the response headers. */
  sampleRate: number
  /** Raw PCM16 chunks in arrival order. */
  chunks: ReadableStream<Uint8Array>
}

/**
 * Open the progressive route. The promise resolves on the response headers,
 * before the synthesis is complete; a failure before the first frame is a
 * normal coded error, just like the WAV route.
 */
export async function openSpeechStream(
  request: TtsSynthesizeRequest,
  options: { signal?: AbortSignal | undefined } = {},
): Promise<SpeechStream> {
  let response: Response
  try {
    response = await fetch(RU_TTS_STREAM_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new TtsClientError('cancelled', 'the stream was cancelled')
    }
    throw new TtsClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) throw await failure(response, 'stream')

  const rate = Number(response.headers.get('x-sample-rate') ?? '0')
  if (!Number.isFinite(rate) || rate <= 0 || response.body === null
      || typeof ReadableStream === 'undefined') {
    throw new TtsClientError('generic', 'the stream carried no readable PCM format')
  }
  return { sampleRate: rate, chunks: response.body }
}

/** One open Opus/WebM response for the media-source player. */
export interface OpusSpeechStream {
  chunks: ReadableStream<Uint8Array>
}

/**
 * Open the encoded route. Headers arrive before the synthesis completes, so
 * the first WebM bytes can be appended while the engine keeps working.
 * @param request - text and optional voice override.
 * @param options - abort signal for a replaced or closed take.
 * @returns the response body as a byte stream.
 */
export async function openOpusSpeech(
  request: TtsSynthesizeRequest,
  options: { signal?: AbortSignal | undefined } = {},
): Promise<OpusSpeechStream> {
  let response: Response
  try {
    response = await fetch(RU_TTS_STREAM_OPUS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new TtsClientError('cancelled', 'the stream was cancelled')
    }
    throw new TtsClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) throw await failure(response, 'stream-opus')
  if (response.body === null || typeof ReadableStream === 'undefined') {
    throw new TtsClientError('generic', 'the stream carried no readable audio body')
  }
  return { chunks: response.body }
}


/**
 * Fetch the word timings of the take a request names.
 *
 * The Host answers newline-delimited JSON: partial updates while the take is
 * still synthesizing and a final line with `complete: true`. Each parsed line
 * reaches `onTimings` as it arrives; the last arrived timings are returned.
 * @param request - the same text, voice and model sent to the encoded route.
 * @param onTimings - receives every update in order as it arrives.
 * @returns the timings, or null when the Host has none for that take.
 */
export async function requestWordTimings(
  request: TtsSynthesizeRequest,
  onTimings?: (timings: TakeTimings) => void,
): Promise<TakeTimings | null> {
  let response: Response
  try {
    response = await fetch(RU_TTS_WORD_TIMINGS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
    })
  } catch (error) {
    throw new TtsClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (response.status === 204) return null
  if (!response.ok) throw await failure(response, 'word timings')
  const body = response.body
  if (body === null || body === undefined) {
    // A response without a readable body carries one whole payload.
    try {
      return parseTakeTimings(await response.json() as unknown)
    } catch {
      return null
    }
  }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let last: TakeTimings | null = null
  const accept = (line: string): void => {
    const trimmed = line.trim()
    if (trimmed === '') return
    let parsed: TakeTimings | null
    try {
      parsed = parseTakeTimings(JSON.parse(trimmed) as unknown)
    } catch {
      // A malformed line is skipped; later lines may still be valid.
      return
    }
    if (parsed === null) return
    last = parsed
    try {
      onTimings?.(parsed)
    } catch {
      // A failed listener must not abort reading the rest of the stream.
    }
  }
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      if (next.value === undefined) continue
      buffer += decoder.decode(next.value, { stream: true })
      for (;;) {
        const newline = buffer.indexOf('\n')
        if (newline === -1) break
        accept(buffer.slice(0, newline))
        buffer = buffer.slice(newline + 1)
      }
    }
    buffer += decoder.decode()
    accept(buffer)
  } catch {
    // An interrupted stream keeps the updates that already arrived and stops
    // the connection instead of leaving the reader open.
    await reader.cancel().catch(() => undefined)
  } finally {
    reader.releaseLock?.()
  }
  return last
}

/** Phase a running bundle download is in. */
export type BundlePhase = 'manifest' | 'download' | 'verify' | 'install'

/** Component one download task installs. */
export type BundleComponent = 'teratts' | 'gigaedge' | 'accent'

/** The accent component already on disk, as the status route probes it. */
export interface BundleAccentView {
  present: boolean
  valid: boolean
  path: string
  variant?: string
}

/** The bundle already on disk, as the status route probes it. */
export interface BundleInstalledView {
  present: boolean
  valid: boolean
  path: string
  bundleVersion?: string
  voices?: string[]
}

/** Snapshot of the bundle downloader. */
export interface BundleSnapshotView {
  state: 'idle' | 'running' | 'failed'
  component?: BundleComponent
  variant?: string
  phase?: BundlePhase
  fileIndex?: number
  fileCount?: number
  currentFile?: string
  bytesDone?: number
  bytesTotal?: number
  bytesPerSecond?: number
  installed: BundleInstalledView
  accent: BundleAccentView
  error?: { code: string; message: string }
  /** The requested configuration was already installed; nothing ran. */
  alreadyInstalled?: boolean
}

/** A bundle route failure carrying the Host's stable code. */
export class BundleClientError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'BundleClientError'
  }
}

/** Read the bundle downloader snapshot. */
export async function fetchBundleStatus(): Promise<BundleSnapshotView> {
  const response = await fetch(RU_TTS_BUNDLE_PATH, { method: 'GET', cache: 'no-store' })
  if (!response.ok) throw new BundleClientError('generic', `bundle status failed with HTTP ${response.status}`)
  return await response.json() as BundleSnapshotView
}

/**
 * Start a bundle download with the saved settings.
 * @param component - component to install; the TeraTTSv2 bundle by default when omitted.
 * @param variant - accent variant id, for an accent task.
 */
export async function startBundleDownload(
  component: BundleComponent = 'teratts',
  variant?: string | undefined,
): Promise<BundleSnapshotView> {
  let response: Response
  try {
    response = await fetch(RU_TTS_BUNDLE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ component, ...(variant === undefined ? {} : { variant }) }),
    })
  } catch (error) {
    throw new BundleClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (response.ok || response.status === 202) return await response.json() as BundleSnapshotView
  throw await bundleFailure(response)
}

/** Cancel the running bundle download. */
export async function cancelBundleDownload(): Promise<void> {
  const response = await fetch(RU_TTS_BUNDLE_PATH, { method: 'DELETE' })
  if (!response.ok && response.status !== 204) throw await bundleFailure(response)
}

/** Turn a failed bundle response into an error carrying the Host's code. */
async function bundleFailure(response: Response): Promise<BundleClientError> {
  let code = 'generic'
  let message = `bundle request failed with HTTP ${response.status}`
  try {
    const body = await response.json() as { error?: { code?: unknown; message?: unknown } }
    if (typeof body.error?.code === 'string') code = body.error.code
    if (typeof body.error?.message === 'string') message = body.error.message
  } catch {
    // Non-JSON failure body: keep the fallback message.
  }
  return new BundleClientError(code, message)
}
