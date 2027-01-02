/**
 * Local TeraTTSv2 speech synthesis, Host half.
 *
 * The browser asks what the engine can do (`status`) and what one text sounds
 * like (`synthesize` or a stream). Two routes report and control the bundle
 * download and the derived audio cache. The sidecar stays behind this plugin:
 * the page never spawns it and never sees its protocol.
 * @module dsh-ru-tts
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-settings'
import z from '@deepseek-ai/schemastery'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { AudioCache } from './audio-cache.ts'
import { BundleDownloader } from './bundle-downloader.ts'
import { DownloadError } from './download.ts'
import type { DownloadErrorCode } from './download.ts'
import { readJsonBody, sendBytes, sendError, sendJson } from './http.ts'
import { createServiceLog } from './log.ts'
import { createOpusStreamHandler } from './opus-route.ts'
import type { SharedOpusTake } from './opus-route.ts'
import { InFlightTakes } from './inflight-takes.ts'
import { createWordTimingsHandler } from './word-timings-route.ts'
import type { TakeTimings } from './word-timings.ts'

import {
  DEFAULT_BUNDLE_PATH, DEFAULT_CACHE_MAX_AGE_DAYS,
  DEFAULT_CACHE_MAX_BYTES, DEFAULT_CODE_BLOCK_MODE, DEFAULT_ENGINE,
  DEFAULT_ENGLISH_READING, DEFAULT_MAX_CHARS, DEFAULT_ONNX_RUNTIME_PATH,
  DEFAULT_SERVICE_PATH, DEFAULT_TABLE_MODE, DEFAULT_TIMEOUT_MS, DEFAULT_VOICE,
  normalizeEngine, RU_TTS_BUNDLE_PATH, RU_TTS_CACHE_CLEAR_PATH, RU_TTS_STATUS_PATH,
  RU_TTS_STREAM_OPUS_PATH, RU_TTS_STREAM_PATH, RU_TTS_SYNTHESIZE_PATH, RU_TTS_WORD_TIMINGS_PATH,
} from './settings.ts'

import type { TtsErrorBody, TtsErrorCode, TtsSettings, TtsStatusView } from './settings.ts'
import { stopServiceClient } from './service.ts'
import { createSayTool, SPEECH_DIR } from './tool.ts'
import type { StreamEngineDeps } from './tts.ts'
import {
  engineSampleRate, engineStatus, readSynthesisRequest, resolveEngineConfig, statusFor,
  synthesizeSpeech, synthesizeSpeechStream, TtsError,
} from './tts.ts'

/** Cordis plugin name (the profile entry id). */
export const name = 'ru-tts'

/** Live, volatile settings projected into the configuration card. */
export interface Config {
  /** Engine selection (`gigaedge` or `teratts`); the schema fills the default. */
  engine: Volatile<string | undefined>
  servicePath: Volatile<string | undefined>
  bundlePath: Volatile<string | undefined>
  onnxRuntimePath: Volatile<string | undefined>
  voice: Volatile<string | undefined>
  /** Model voice map as compact JSON; the card edits it as a list. */
  modelVoiceMap: Volatile<string | undefined>
  codeBlockMode: Volatile<string | undefined>
  englishReading: Volatile<string | undefined>
  tableMode: Volatile<string | undefined>
  /** JSON array of pronunciation entries. */
  dictionary: Volatile<string | undefined>

  maxChars: Volatile<number>
  timeoutMs: Volatile<number>
  bundleUrl: Volatile<string | undefined>
  /** Release base URL for the accent component; blank uses its default tag. */
  accentUrl: Volatile<string | undefined>
  /** Accent variant to install (`int8` or `fp32`); blank uses int8. */
  accentVariant: Volatile<string | undefined>
  /** Access-age limit for cached takes, in days. */
  cacheMaxAgeDays: Volatile<number>
  /** Byte budget for cached takes. */
  cacheMaxBytes: Volatile<number>
}

/** Schemastery schema: every field is volatile so the card can edit it live. */
export const Config = z.object({
  engine: z.string().default(DEFAULT_ENGINE).volatile(),
  servicePath: z.string().default(DEFAULT_SERVICE_PATH).volatile(),
  bundlePath: z.string().default(DEFAULT_BUNDLE_PATH).volatile(),
  onnxRuntimePath: z.string().default(DEFAULT_ONNX_RUNTIME_PATH).volatile(),
  voice: z.string().default(DEFAULT_VOICE).volatile(),
  modelVoiceMap: z.string().default('').volatile(),
  codeBlockMode: z.string().default(DEFAULT_CODE_BLOCK_MODE).volatile(),
  englishReading: z.string().default(DEFAULT_ENGLISH_READING).volatile(),
  tableMode: z.string().default(DEFAULT_TABLE_MODE).volatile(),
  dictionary: z.string().default('').volatile(),
  maxChars: z.number().step(1).min(1).default(DEFAULT_MAX_CHARS).volatile(),

  timeoutMs: z.number().step(1).min(1).default(DEFAULT_TIMEOUT_MS).volatile(),
  bundleUrl: z.string().default('').volatile(),
  accentUrl: z.string().default('').volatile(),
  accentVariant: z.string().default('').volatile(),
  cacheMaxAgeDays: z.number().step(1).min(1).default(DEFAULT_CACHE_MAX_AGE_DAYS).volatile(),
  cacheMaxBytes: z.number().step(1).min(1).default(DEFAULT_CACHE_MAX_BYTES).volatile(),
})

/** Read one consistent settings snapshot at the start of an operation. */
function section(config: Config): TtsSettings {
  return {
    engine: config.engine?.get() ?? '',
    servicePath: config.servicePath.get(),
    bundlePath: config.bundlePath.get(),
    onnxRuntimePath: config.onnxRuntimePath.get(),
    voice: config.voice.get(),
    modelVoiceMap: config.modelVoiceMap?.get(),
    codeBlockMode: config.codeBlockMode.get(),
    englishReading: config.englishReading.get(),
    tableMode: config.tableMode.get(),
    dictionary: config.dictionary?.get(),
    maxChars: config.maxChars.get(),

    timeoutMs: config.timeoutMs.get(),
    bundleUrl: config.bundleUrl.get(),
    accentUrl: config.accentUrl?.get() ?? '',
    accentVariant: config.accentVariant?.get() ?? '',
    cacheMaxAgeDays: config.cacheMaxAgeDays?.get(),
    cacheMaxBytes: config.cacheMaxBytes?.get(),
  }
}

/** Narrow an unknown failure onto the route's error body. */
function failure(error: unknown): TtsError {
  return error instanceof TtsError
    ? error
    : new TtsError('engine-failed', error instanceof Error ? error.message : String(error), error)
}

/**
 * Build the `POST /api/ru-tts/stream` handler.
 *
 * Headers are written on the first PCM frame, so a failure before any audio
 * can still use the synthesize route's JSON error vocabulary. After the first
 * frame the body is raw PCM16 and a later failure only ends the response:
 * no partial stream is presented as complete and nothing is persisted.
 */
export function createStreamHandler(
  settings: () => TtsSettings,
  deps: StreamEngineDeps = {},
): (req: IncomingMessage, res: ServerResponse) => void {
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
      const engine = resolveEngineConfig(settings())
      const controller = new AbortController()
      let sampleRate = 0
      let started = false

      // A disconnect ends the HTTP stream and cancels the sidecar job.
      res.on('close', () => { if (!res.writableEnded) controller.abort() })
      const begin = (): void => {
        if (started) return
        started = true
        res.statusCode = 200
        res.setHeader('content-type', `audio/l16;rate=${sampleRate};channels=1`)
        res.setHeader('x-sample-rate', String(sampleRate))
        res.setHeader('cache-control', 'no-store')
      }

      try {
        const request = readSynthesisRequest(body)
        sampleRate = await engineSampleRate(engine, deps)
        if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
          throw new TtsError('engine-failed', 'The engine reported no valid sample rate.')
        }
        await synthesizeSpeechStream(
          engine,
          request,
          (chunk) => {
            if (controller.signal.aborted) return
            begin()
            res.write(chunk)
          },
          { ...deps, signal: controller.signal },
        )
        begin()
        res.end()
      } catch (error) {
        if (!started && !res.writableEnded && !res.destroyed && !controller.signal.aborted) {
          const problem = failure(error)
          const payload: TtsErrorBody = { error: { code: problem.code, message: problem.message } }
          sendError(res, statusFor(problem.code), payload)
          return
        }
        if (!res.writableEnded && !res.destroyed) res.destroy()
      }
    })()
  }
}

/** HTTP status of a download failure code. */
function bundleStatus(code: DownloadErrorCode): number {
  switch (code) {
    case 'bundle-busy':
      return 409
    case 'bundle-source-invalid':
    case 'bundle-manifest-invalid':
    case 'bundle-component-mismatch':
    case 'bundle-variant-invalid':
      return 400
    case 'bundle-disk-space':
      return 507
    default:
      return 502
  }
}

/**
 * Register the settings policy, the agent tool and the Web routes.
 * Every route relies on the WebServer's default `required` admission, so the
 * connection trust fence and credential check run before the handler.
 */
/**
 * Remove the WAV files `ru-tts-say` wrote for an archived session.
 */
export async function cleanupArchivedSessionAudio(
  ctx: Context,
  sessionId: string,
  log?: { write(message: string): void },
): Promise<void> {
  let cwd: string | undefined
  try {
    const live = (ctx as any).sessions?.get?.(sessionId)
    cwd = live?.header?.cwd
    if (typeof cwd !== 'string' || cwd === '') {
      const snapshot = await (ctx as any).sessionPersistence?.stat?.(sessionId)
      cwd = snapshot?.header?.cwd
    }
    if (typeof cwd !== 'string' || cwd === '') return
    const directory = join(cwd, SPEECH_DIR)
    await rm(directory, { recursive: true, force: true })
    log?.write(`archived session audio cleaned: ${directory}`)
  } catch (error) {
    log?.write(`archived session audio cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Register the settings policy, the agent tool and the Web routes.
 */
export function apply(ctx: Context, config: Config): void {
  const log = createServiceLog()
  // The model lives in the child process: stop it with the plugin.
  ctx.effect(() => () => { void stopServiceClient() }, 'dsh-ru-tts: sidecar')

  // One cache per Host process; the route and both operator routes share it.
  const audioCache = new AudioCache()

  // Drop the WAV files `ru-tts-say` wrote for a session once it is archived,
  // so archived sessions do not keep their speech files on disk.
  ctx.on('workspace/session-archived' as never, (request: { sessionId?: string }) => {
    const sessionId = request?.sessionId
    if (typeof sessionId !== 'string' || sessionId === '') return
    void cleanupArchivedSessionAudio(ctx, sessionId, log)
  })
  // the timings side channel joins that same work.
  const opusTakes = new InFlightTakes<SharedOpusTake, TakeTimings>()
  const cacheLimits = (): { maxBytes: number; maxAgeDays: number } => {
    const settings = section(config)
    return {
      maxBytes: settings.cacheMaxBytes ?? DEFAULT_CACHE_MAX_BYTES,
      maxAgeDays: settings.cacheMaxAgeDays ?? DEFAULT_CACHE_MAX_AGE_DAYS,
    }
  }
  ctx.effect(() => {
    const timer = setInterval(() => {
      const { maxBytes, maxAgeDays } = cacheLimits()
      void audioCache.applyRetention(maxBytes, maxAgeDays).catch(() => undefined)
    }, 60 * 60 * 1000)
    timer.unref?.()
    return () => { clearInterval(timer) }
  }, 'dsh-ru-tts: audio cache')

  // This plugin owns its configuration card, so no auto-generated one.
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'dsh-ru-tts: settings policy')
  })

  ctx.inject(['tools'], (child) => {
    child.effect(() => {
      const tools = (child as unknown as { tools?: { register?(tool: unknown): () => void } }).tools
      if (typeof tools?.register !== 'function') return () => undefined
      const dispose = tools.register(createSayTool({
        synthesize: async (request) => {
          const engine = resolveEngineConfig(section(config))
          return await synthesizeSpeech(engine, request)
        },
        log: message => log.write(message),
      }))
      return () => { dispose?.() }
    }, 'dsh-ru-tts: say tool')
  })

  ctx.inject(['webServer'], (child) => {
    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_STATUS_PATH,
      handler: (req, res) => {
        if (req.method !== 'GET') {
          sendError(res, 405, { error: { code: 'bad-request', message: 'GET only.' } })
          return
        }
        void (async () => {
          try {
            const view: TtsStatusView = {
              ...(await engineStatus(resolveEngineConfig(section(config)))),
              cache: await audioCache.stats(),
            }
            sendJson(res, 200, view)
          } catch (error: unknown) {
            const problem = failure(error)
            sendError(res, statusFor(problem.code), {
              error: { code: problem.code, message: problem.message },
            })
          }
        })()
      },
    }), `dsh-ru-tts: GET ${RU_TTS_STATUS_PATH}`)

    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_CACHE_CLEAR_PATH,
      handler: (req, res) => {
        if (req.method !== 'POST') {
          sendError(res, 405, { error: { code: 'bad-request', message: 'POST only.' } })
          return
        }
        void audioCache.clear().then(
          stats => { sendJson(res, 200, stats) },
          () => {
            sendError(res, 502, {
              error: { code: 'cache-failed', message: 'The audio cache could not be cleared.' },
            })
          },
        ).catch(() => undefined)
      },
    }), `dsh-ru-tts: POST ${RU_TTS_CACHE_CLEAR_PATH}`)

    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_SYNTHESIZE_PATH,
      handler: (req, res) => {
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
          try {
            const wav = await synthesizeSpeech(
              resolveEngineConfig(section(config)),
              readSynthesisRequest(body),
            )
            sendBytes(res, 200, 'audio/wav', wav)
          } catch (error) {
            const problem = failure(error)
            const payload: TtsErrorBody = { error: { code: problem.code, message: problem.message } }
            sendError(res, statusFor(problem.code), payload)
          }
        })()
      },
    }), `dsh-ru-tts: POST ${RU_TTS_SYNTHESIZE_PATH}`)

    // Progressive playback: the browser can sound the opening while the rest
    // of a long answer is still being synthesized. The same admission and
    // error vocabulary as the WAV route apply.
    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_STREAM_PATH,
      handler: createStreamHandler(() => section(config)),
    }), `dsh-ru-tts: POST ${RU_TTS_STREAM_PATH}`)

    // Encoded playback for the session dock: a cache hit streams stored WebM,
    // a miss synthesizes, streams and stores the complete take.
    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_STREAM_OPUS_PATH,
      handler: createOpusStreamHandler(() => section(config), {
        cache: audioCache,
        takes: opusTakes,
        limits: cacheLimits,
      }),
    }), `dsh-ru-tts: POST ${RU_TTS_STREAM_OPUS_PATH}`)

    // The timings side channel of the encoded route: it answers from the
    // stored take or joins the synthesis the audio request started.
    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_WORD_TIMINGS_PATH,
      handler: createWordTimingsHandler(() => section(config), {
        cache: audioCache,
        takes: opusTakes,
      }),
    }), `dsh-ru-tts: POST ${RU_TTS_WORD_TIMINGS_PATH}`)

    // One downloader per plugin instance: the running task survives a route
    // handler and can be cancelled from any client tab.
    const downloader = new BundleDownloader({
      destination: () => resolveEngineConfig(section(config)).bundlePath,
      engine: () => normalizeEngine(section(config).engine),
      source: () => section(config).bundleUrl ?? '',
      accentSource: () => section(config).accentUrl ?? '',
      accentVariant: () => section(config).accentVariant ?? '',
      // The sidecar reads the bundle and accent variant once, at start-up; drop
      // the warmed process so the next synthesis runs the installed copy.
      onInstalled: () => { void stopServiceClient() },
      log: message => log.write(`[download] ${message}`),
    })

    const sendBundleError = (res: ServerResponse, error: unknown): void => {
      const code = error instanceof DownloadError ? error.code : 'bundle-download-failed'
      sendError(res, bundleStatus(code), {
        error: { code: code as TtsErrorCode, message: error instanceof Error ? error.message : String(error) },
      })
    }

    child.effect(() => child.webServer.register({
      kind: 'exact',
      path: RU_TTS_BUNDLE_PATH,
      handler: (req, res) => {
        if (req.method === 'GET') {
          void downloader.status().then(view => sendJson(res, 200, view))
          return
        }
        if (req.method === 'POST') {
          void (async () => {
            const body = await readJsonBody(req)
            if (body !== undefined && body.component !== undefined
              && body.component !== 'teratts' && body.component !== 'gigaedge'
              && body.component !== 'accent') {
              sendError(res, 400, {
                error: {
                  code: 'bundle-variant-invalid',
                  message: 'component must be "teratts", "gigaedge" or "accent".',
                },
              })
              return
            }
            if (body !== undefined && body.variant !== undefined && typeof body.variant !== 'string') {
              sendError(res, 400, { error: { code: 'bundle-variant-invalid', message: 'variant must be a string.' } })
              return
            }
            try {
              const component = body?.component === 'accent'
                ? 'accent'
                : body?.component === 'gigaedge' || body?.component === 'teratts'
                  ? body.component
                  : normalizeEngine(section(config).engine)
              const view = await downloader.start({
                component,
                ...(typeof body?.variant === 'string' ? { variant: body.variant } : {}),
              })
              sendJson(res, 202, view)
            } catch (error) {
              sendBundleError(res, error)
            }
          })()
          return
        }
        if (req.method === 'DELETE') {
          downloader.cancel().then(
            () => {
              res.statusCode = 204
              res.setHeader('cache-control', 'no-store')
              res.end()
            },
            (error: unknown) => { sendBundleError(res, error) },
          )
          return
        }
        sendError(res, 405, { error: { code: 'bad-request', message: 'GET, POST or DELETE only.' } })
      },
    }), `dsh-ru-tts: ${RU_TTS_BUNDLE_PATH}`)
  })
}
