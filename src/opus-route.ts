/**
 * `POST /api/ru-tts/stream-opus`: the encoded counterpart of the PCM stream.
 *
 * The Host starts one ffmpeg encoder per miss, pipes the engine's PCM into it
 * and forwards the growing WebM body to the browser as soon as bytes arrive.
 * A complete take is stored under a content key so a later replay can be
 * served without synthesis. Identical in-flight requests join one synthesis,
 * cancelled only when its last subscriber leaves.
 * @module dsh-ru-tts/opus-route
 */

import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { AudioCache } from './audio-cache.ts'
import type { CacheLimits } from './audio-cache.ts'
import { readJsonBody, sendError } from './http.ts'
import { InFlightTakes } from './inflight-takes.ts'
import { OPUS_CONTENT_TYPE, OpusEncoder } from './opus-stream.ts'
import type { OpusEncoderLike } from './opus-stream.ts'
import {
  DEFAULT_CACHE_MAX_AGE_DAYS, DEFAULT_CACHE_MAX_BYTES,
} from './settings.ts'
import type { TtsSettings, TtsErrorBody } from './settings.ts'
import { takeKeyFor } from './take-key.ts'
import {
  engineDescription, readSynthesisRequest, resolveEngineConfig, statusFor, synthesizeSpeechStream,
  TtsError,
} from './tts.ts'
import type { StreamEngineDeps, TtsEngineConfig, TtsSynthesis } from './tts.ts'
import { completeTakeTimings } from './word-timings.ts'
import type { TakeTimings } from './word-timings.ts'

/** One completed take shared by every subscriber to a key. */
export interface SharedOpusTake {
  sampleRate: number
  data: Buffer
  /** Word timings of the same synthesis; null when the engine reported none. */
  timings: TakeTimings | null
}

/** Cache surface the route needs; tests inject an in-memory double. */
export interface OpusCacheStore {
  get(key: string): Promise<Buffer | null>
  put(key: string, data: Uint8Array): Promise<void>
  getTimings(key: string): Promise<TakeTimings | null>
  putTimings(key: string, timings: TakeTimings): Promise<void>
  applyRetention(maxBytes: number, maxAgeDays: number): Promise<void>
}

/** Injection seams for archive and cache behavior. */
export interface OpusStreamDeps extends StreamEngineDeps {
  encoderFactory?: ((binary: string, sampleRate: number) => OpusEncoderLike) | undefined
  cache?: OpusCacheStore | undefined
  takes?: InFlightTakes<SharedOpusTake, TakeTimings> | undefined
  limits?: (() => CacheLimits) | undefined
}

/** Everything one shared synthesis needs. */
interface SynthesisContext {
  engine: TtsEngineConfig
  request: TtsSynthesis
  deps: OpusStreamDeps
  res: ServerResponse
  signal: AbortSignal
  cache: OpusCacheStore
  key: string | null
  limits: () => CacheLimits
  /** Publishes cumulative timings to every subscriber of this take. */
  publish: (timings: TakeTimings) => void
}

/** Send one complete take with the headers a fresh synthesis would use. */
function sendTake(res: ServerResponse, take: SharedOpusTake, key: string | null): void {
  res.statusCode = 200
  res.setHeader('content-type', OPUS_CONTENT_TYPE)
  res.setHeader('x-sample-rate', String(take.sampleRate))
  if (key !== null) res.setHeader('x-ru-tts-take-key', key)
  res.setHeader('cache-control', 'no-store')
  res.end(take.data)
}

/** Narrow an unknown failure onto the route's error body. */
function failureFor(error: unknown): TtsError {
  return error instanceof TtsError
    ? error
    : new TtsError('engine-failed', error instanceof Error ? error.message : String(error), error)
}

/** Send a coded failure while the response can still carry JSON. */
function sendFailure(res: ServerResponse, error: unknown): void {
  if (res.writableEnded || res.destroyed) return
  const problem = failureFor(error)
  const payload: TtsErrorBody = { error: { code: problem.code, message: problem.message } }
  sendError(res, statusFor(problem.code), payload)
}

/** Whether the client left before the handler could answer. */
function responseClosed(res: ServerResponse): boolean {
  return res.destroyed || res.writableEnded
}

/**
 * Synthesize one miss, stream its bytes to the leading subscriber and collect
 * them for the store. The shared signal is owned by the in-flight table, so a
 * single subscriber leaving does not stop the work for the others.
 * @param context - resolved request, response and injection seams.
 * @returns the complete take handed to every subscriber.
 */
async function synthesizeShared(context: SynthesisContext): Promise<SharedOpusTake> {
  const {
    engine, request, deps, res, signal, cache, key, limits, publish,
  } = context
  const factory = deps.encoderFactory ?? ((binary: string, rate: number) => new OpusEncoder(binary, rate))
  let encoder: OpusEncoderLike | null = null
  let started = false
  let abandoned = false
  let encoderFailure: string | null = null
  let resume: (() => void) | null = null
  let onAbort: (() => void) | null = null
  const chunks: Buffer[] = []

  const onClose = (): void => { if (!res.writableEnded) abandoned = true }
  res.on('close', onClose)
  const begin = (sampleRate: number): void => {
    if (started) return
    started = true
    res.statusCode = 200
    res.setHeader('content-type', OPUS_CONTENT_TYPE)
    res.setHeader('x-sample-rate', String(sampleRate))
    if (key !== null) res.setHeader('x-ru-tts-take-key', key)
    res.setHeader('cache-control', 'no-store')
  }

  try {
    const described = await engineDescription(engine, deps)
    if (described.ffmpegPath === null) {
      throw new TtsError(
        'encoder-missing',
        'ffmpeg is not available to the speech sidecar, so encoded playback cannot start.',
      )
    }
    const sampleRate = described.sampleRate
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new TtsError('engine-failed', 'The engine reported no valid sample rate.')
    }
    encoder = factory(described.ffmpegPath, sampleRate)
    const active = encoder
    onAbort = (): void => { active.kill() }
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) active.kill()
    const out = active.stdout as NodeJS.ReadableStream & {
      pause?(): void
      resume?(): void
    }
    out.on('data', (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.from(chunk))
      if (abandoned || signal.aborted || res.destroyed) return
      begin(sampleRate)
      if (!res.write(chunk)) out.pause?.()
    })
    resume = (): void => { out.resume?.() }
    res.on('drain', resume)

    const synthesized = await synthesizeSpeechStream(engine, request, (chunk) => {
      if (signal.aborted) return
      try {
        active.write(chunk)
      } catch (error: unknown) {
        encoderFailure = error instanceof Error ? error.message : String(error)
      }
    }, {
      ...deps,
      signal,
      // Partial updates travel immediately; the final update waits for the
      // encoder and the store, so a failed encode never claims complete timings.
      onTimings: (update) => {
        if (update.complete === false) publish(update)
      },
    })
    const timings: TakeTimings | null = synthesized.words.length === 0
      ? null
      : { text: synthesized.text, words: synthesized.words }

    if (resume !== null) res.removeListener('drain', resume)
    active.end()
    const code = await active.waitForExit()
    if (code !== 0 && !signal.aborted) {
      throw new TtsError(
        'encoder-failed',
        active.diagnostics || `ffmpeg exited with code ${String(code)} before the stream ended.`,
      )
    }
    if (encoderFailure !== null && !signal.aborted) {
      throw new TtsError('encoder-failed', encoderFailure)
    }

    const data = Buffer.concat(chunks)
    // Store before ending the response: a client that observes completion can
    // immediately replay the take, and a status read never races the write.
    // The store is derived data, so a failure here must not fail a playback.
    if (key !== null && !signal.aborted) {
      try {
        const bounds = limits()
        await cache.applyRetention(bounds.maxBytes, bounds.maxAgeDays)
        await cache.put(key, data)
        if (timings !== null) {
          try {
            await cache.putTimings(key, timings)
          } catch {
            // A replay without timings marks the first word; audio stays.
          }
        }
        // The new take can cross the budget; enforce it again with those
        // bytes included so usage never stays above the cap.
        await cache.applyRetention(bounds.maxBytes, bounds.maxAgeDays)
      } catch {
        // Best effort: the next identical request simply synthesizes again.
      }
    }
    publish(completeTakeTimings(synthesized.text, synthesized.words))
    if (!abandoned && !res.destroyed && !res.writableEnded) {
      begin(sampleRate)
      res.end()
    }
    return { sampleRate, data, timings }
  } catch (error: unknown) {
    encoder?.kill()
    const problem = failureFor(error)
    const failure = encoderFailure === null || problem.code !== 'engine-failed'
      ? problem
      : new TtsError('encoder-failed', encoderFailure)
    if (!started && !abandoned && !signal.aborted) sendFailure(res, failure)
    else if (!res.writableEnded && !res.destroyed) res.destroy()
    throw failure
  } finally {
    res.removeListener('close', onClose)
    if (resume !== null) res.removeListener('drain', resume)
    if (onAbort !== null) signal.removeEventListener('abort', onAbort)
    if (signal.aborted) encoder?.kill()
  }
}

/**
 * Build the Opus route handler.
 * @param settings - live settings snapshot provider.
 * @param deps - optional client, encoder and cache overrides.
 * @returns the Web route handler.
 */
export function createOpusStreamHandler(
  settings: () => TtsSettings,
  deps: OpusStreamDeps = {},
): (req: IncomingMessage, res: ServerResponse) => void {
  const cache = deps.cache ?? new AudioCache()
  const takes = deps.takes ?? new InFlightTakes<SharedOpusTake, TakeTimings>()
  const limits = deps.limits ?? (() => ({
    maxBytes: DEFAULT_CACHE_MAX_BYTES,
    maxAgeDays: DEFAULT_CACHE_MAX_AGE_DAYS,
  }))

  return (req, res) => {
    if (req.method !== 'POST') {
      sendError(res, 405, { error: { code: 'bad-request', message: 'POST only.' } })
      return
    }
    void (async () => {
      const body = await readJsonBody(req)
      if (body === undefined) {
        sendError(res, 400, { error: { code: 'bad-request', message: 'Request body is not a JSON object.' } })
        return
      }
      const request = readSynthesisRequest(body)
      const engine = resolveEngineConfig(settings())
      const take = await takeKeyFor(engine, request)
      const key = take?.key ?? null

      if (responseClosed(res)) return
      if (take !== null) {
        try {
          const hit = await cache.get(take.key)
          if (responseClosed(res)) return
          if (hit !== null) {
            sendTake(res, {
              sampleRate: take.identity.sampleRate,
              data: hit,
              timings: await cache.getTimings(take.key),
            }, take.key)
            return
          }
        } catch {
          // A read failure is a miss; synthesis must still be possible.
        }
      }
      if (responseClosed(res)) return

      const joinKey = key ?? `uncacheable:${randomUUID()}`
      const shared = takes.join(joinKey, (signal, publish) => synthesizeShared({
        engine, request, deps, res, signal, cache, key, limits,
        publish: update => { publish(update) },
      }))

      let released = false
      const release = (): void => {
        if (released) return
        released = true
        shared.release()
      }
      res.on('close', () => { if (!res.writableEnded) release() })
      try {
        if (shared.leader) {
          // The synthesis writes progressive bytes straight to this response.
          await shared.value
        } else {
          sendTake(res, await shared.value, key)
        }
      } catch (error: unknown) {
        // A leader's synthesis already reported its own failure.
        if (!shared.leader) sendFailure(res, error)
      } finally {
        release()
      }
    })().catch((error: unknown) => {
      if (responseClosed(res)) return
      if (res.headersSent) res.destroy()
      else sendFailure(res, error)
    })
  }
}
