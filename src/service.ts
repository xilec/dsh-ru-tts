/**
 * Sidecar client. One long-lived process per configuration serves every
 * synthesis in a Host profile, so the model is loaded once.
 *
 * The protocol is newline-delimited JSON on stdio. Requests carry ids, audio
 * frames arrive before a terminal `done`, and diagnostics stay on stderr.
 * @module dsh-ru-tts/service
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface, type Interface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { DEFAULT_ENGINE, DEFAULT_TIMEOUT_MS, ENGINE_DIRS } from './settings.ts'
import type { DictionaryEntry } from './dictionary.ts'
import type { TtsEngine, TtsErrorCode, TtsVoice } from './settings.ts'
import { parseWordTimings } from './word-timings.ts'
import type { WordTiming } from './word-timings.ts'

/** Failure codes the client can report. */
export type ServiceErrorCode = TtsErrorCode | 'shutting-down'

/** A failure carrying a stable code. */
export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'ServiceError'
  }
}

/** One audio frame of a synthesis answer. */
export interface AudioFrame {
  seq: number
  format: 'wav' | 'pcm'
  data: Uint8Array
}

/** One synthesis call and its optional reading preferences. */
export interface SynthesisRequest {
  text: string
  voice: string
  codeBlockMode?: string | undefined
  englishReading?: string | undefined
  /** User pronunciation overrides; omitted keeps the built-in readings. */
  dictionary?: DictionaryEntry[] | undefined
}

/** Map the client's camelCase options onto the wire's snake_case fields. */
export function wireRequest(request: SynthesisRequest): Record<string, unknown> {
  return {
    text: request.text,
    voice: request.voice,
    ...(request.codeBlockMode === undefined ? {} : { code_block_mode: request.codeBlockMode }),
    ...(request.englishReading === undefined ? {} : { english_reading: request.englishReading }),
    ...(request.dictionary === undefined ? {} : { dictionary: request.dictionary }),
  }
}


/** Result of `describe` and `warmup`, narrowed from the wire. */
export interface DescribeResult {
  protocolVersion: number
  serviceVersion: string
  engine: string
  ready: boolean
  sampleRate: number
  voices: TtsVoice[]
  detail: string | null
  /** Absolute ffmpeg path reported by the service, or null when unavailable. */
  ffmpegPath: string | null
}


/** One completed non-streaming synthesis. */
export interface SynthesisResult {
  wav: Uint8Array
  durationSec: number
}

/** Options for spawning and supervising the sidecar. */
export interface ServiceClientOptions {
  binary: string
  bundleDir: string
  /** Engine selection passed to the sidecar as `--engine`. */
  engine?: TtsEngine | undefined
  binaryArgs?: string[] | undefined
  env?: Record<string, string> | undefined
  onnxRuntimePath?: string | undefined
  timeoutMs?: number | undefined
  log?: ((message: string) => void) | undefined
}

/** Protocol revision this client understands. */
export const PROTOCOL_VERSION = 1

/** Error codes the wire is allowed to carry. */
const WIRE_CODES: ReadonlySet<string> = new Set([
  'bad-request', 'unsupported', 'bundle-missing', 'engine-failed',
  'voice-unknown', 'text-invalid', 'cancelled', 'shutting-down',
])

interface Pending {
  resolve(value: unknown): void
  reject(error: ServiceError): void
  timer: ReturnType<typeof setTimeout>
  frames: AudioFrame[]
  /** Consumer for a streaming answer; ordinary requests keep buffering. */
  onFrame?: (frame: AudioFrame) => void
}

/** Per-request options of one sidecar call. */
interface RequestOptions {
  onFrame?: (frame: AudioFrame) => void
  signal?: AbortSignal
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function wireCode(value: unknown): ServiceErrorCode {
  return typeof value === 'string' && WIRE_CODES.has(value)
    ? value as ServiceErrorCode
    : 'engine-failed'
}

function spawnError(error: unknown): ServiceError {
  return new ServiceError(
    'service-not-found',
    `could not start the TTS sidecar: ${error instanceof Error ? error.message : String(error)}`,
    error,
  )
}

/**
 * Narrow a wire payload onto the client's `DescribeResult`.
 * A foreign protocol revision is refused before any engine call.
 */
export function toDescribeResult(value: unknown): DescribeResult {
  const record = value !== null && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}
  const described: DescribeResult = {
    protocolVersion: numberOr(record.protocol_version, 0),
    serviceVersion: typeof record.service_version === 'string' ? record.service_version : '',
    engine: typeof record.engine === 'string' ? record.engine : '',
    ready: record.ready === true,
    sampleRate: numberOr(record.sample_rate, 0),
    voices: Array.isArray(record.voices) ? record.voices.flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const voice = item as Record<string, unknown>
      return typeof voice.id === 'string'
        ? [{ id: voice.id, language: typeof voice.language === 'string' ? voice.language : '' }]
        : []
    }) : [],
    detail: typeof record.detail === 'string' ? record.detail : null,
    ffmpegPath: typeof record.ffmpeg_path === 'string' && record.ffmpeg_path !== ''
      ? record.ffmpeg_path
      : null,
}

  if (described.protocolVersion !== PROTOCOL_VERSION) {
    throw new ServiceError(
      'unsupported',
      `the sidecar speaks protocol ${described.protocolVersion}, this plugin needs ${PROTOCOL_VERSION}`,
    )
  }
  return described
}

/** Decode one `audio` frame; unknown containers are ignored. */
export function decodeFrame(message: Record<string, unknown>): AudioFrame | null {
  const format = message.format === 'wav' ? 'wav' : message.format === 'pcm' ? 'pcm' : null
  if (format === null) return null
  const bytes = Buffer.from(typeof message.data === 'string' ? message.data : '', 'base64')
  return { seq: numberOr(message.seq, 0), format, data: new Uint8Array(bytes) }
}

/** One supervised sidecar process. */
export class ServiceClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private reader: Interface | null = null
  private handshake: Promise<DescribeResult> | null = null
  private readonly pending = new Map<string, Pending>()
  private nextId = 0

  constructor(private readonly options: ServiceClientOptions) {}

  /** Read engine identity and voices without loading the model. */
  async describe(): Promise<DescribeResult> {
    const result = toDescribeResult(await this.request('describe', {}, undefined, true))
    this.handshake ??= Promise.resolve(result)
    return result
  }

  /** Load the bundle; the answer has the same shape as `describe`. */
  async warmup(): Promise<DescribeResult> {
    const result = toDescribeResult(await this.request('warmup', {}, undefined, true))
    this.handshake ??= Promise.resolve(result)
    return result
  }

  /** Synthesize one text into a complete WAV. */
  async synthesize(request: SynthesisRequest): Promise<SynthesisResult> {
    const answer = await this.request('synthesize', wireRequest(request)) as {
      frames: AudioFrame[]
      durationSec: number
    }
    const wav = answer.frames.find(frame => frame.format === 'wav')
    if (wav === undefined) {
      throw new ServiceError('engine-failed', 'the sidecar answered without a WAV frame')
    }
    return { wav: wav.data, durationSec: answer.durationSec }
  }

  /**
   * Synthesize one text, handing every PCM frame to `consume` as it arrives.
   * An abort cancels the running sidecar job instead of queueing a cancel
   * request behind it, and rejects the pending stream with `cancelled`.
   */
  async synthesizeStream(
    request: SynthesisRequest,
    consume: (chunk: Uint8Array) => void,
    signal?: AbortSignal,
  ): Promise<{ durationSec: number; words: WordTiming[] }> {
    const answer = await this.request(
      'synthesize',
      { ...wireRequest(request), stream: true },
      undefined,
      false,
      {
        ...(signal === undefined ? {} : { signal }),
        onFrame: (frame) => {
          if (frame.format !== 'pcm') {
            throw new ServiceError('engine-failed', `a streamed answer carried a ${frame.format} frame`)
          }
          consume(frame.data)
        },
      },
    ) as { durationSec?: number; words?: unknown }
    return {
      durationSec: typeof answer.durationSec === 'number' ? answer.durationSec : 0,
      words: parseWordTimings(answer.words),
    }
  }

  /** Signal a running synthesis to stop without waiting for its answer. */
  cancelSynthesis(target: string): boolean {
    if (this.child === null) return false
    this.sendCancel(target)
    return true
  }

  /** Ask the service to flush queued work and exit. */
  async shutdown(): Promise<void> {
    if (this.child === null) return
    try {
      await this.request('shutdown', {}, 5_000, true)
    } catch {
      // A process already gone is the outcome we wanted.
    } finally {
      this.dispose()
    }
  }

  /** Stop the process and fail every pending request. */
  dispose(): void {
    this.reader?.close()
    this.reader = null
    const child = this.child
    this.child = null
    this.handshake = null
    this.failAll(new ServiceError('shutting-down', 'the TTS sidecar was stopped'))
    child?.kill()
  }

  private async request(
    method: string,
    payload: Record<string, unknown> = {},
    timeoutMs = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    skipHandshake = false,
    options: RequestOptions = {},
  ): Promise<unknown> {
    if (!skipHandshake) await this.ensureHandshake()
    const signal = options.signal
    if (signal?.aborted === true) {
      throw new ServiceError('cancelled', 'the request was cancelled before it was sent')
    }
    const child = this.ensure()
    const id = String(++this.nextId)
    return await new Promise<unknown>((resolve, reject) => {
      const onAbort = (): void => {
        // The engine is busy with this very request, so cancel by raw write:
        // a queued cancel would wait behind the job it is meant to stop.
        this.sendCancel(id)
        this.fail(id, new ServiceError('cancelled', 'the request was cancelled'))
      }
      const detach = (): void => { signal?.removeEventListener('abort', onAbort) }
      signal?.addEventListener('abort', onAbort, { once: true })
      const timer = setTimeout(() => {
        this.pending.delete(id)
        if (method === 'synthesize') this.sendCancel(id)
        detach()
        reject(new ServiceError('timeout', `the sidecar did not answer ${method} within ${timeoutMs} ms`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (value) => { detach(); resolve(value) },
        reject: (error) => { detach(); reject(error) },
        timer,
        frames: [],
        ...(options.onFrame === undefined ? {} : { onFrame: options.onFrame }),
      })
      child.stdin.write(`${JSON.stringify({ id, method, ...payload })}\n`, (error) => {
        if (error !== undefined && error !== null) this.fail(id, spawnError(error))
      })
    })
  }

  /** Verify the protocol revision once per process. */
  private ensureHandshake(): Promise<DescribeResult> {
    if (this.handshake === null) {
      this.handshake = this.describe().catch((error: unknown) => {
        this.handshake = null
        throw error
      })
    }
    return this.handshake
  }

  /** Write a cancel request without tracking a response. */
  private sendCancel(target: string): void {
    if (this.child === null) return
    this.child.stdin.write(
      `${JSON.stringify({ id: String(++this.nextId), method: 'cancel', target })}\n`,
      () => undefined,
    )
  }

  private ensure(): ChildProcessWithoutNullStreams {
    if (this.child !== null) return this.child
    const env = { ...process.env, ...this.options.env }
    if (this.options.onnxRuntimePath !== undefined && this.options.onnxRuntimePath !== '') {
      env.ORT_DYLIB_PATH = this.options.onnxRuntimePath
    }
    const args = [
      ...(this.options.binaryArgs ?? []),
      '--engine', this.options.engine ?? DEFAULT_ENGINE,
      '--bundle', this.options.bundleDir,
    ]
    const child = spawn(this.options.binary, args, { stdio: ['pipe', 'pipe', 'pipe'], env })
    child.on('error', (error) => this.break(spawnError(error)))
    child.on('exit', (code, signal) => {
      const how = signal === null ? `exit code ${code ?? 'unknown'}` : `signal ${signal}`
      this.break(new ServiceError('service-not-found', `the TTS sidecar stopped (${how})`))
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => this.options.log?.(chunk.trimEnd()))
    this.reader = createInterface({ input: child.stdout })
    this.reader.on('line', line => this.handleLine(line))
    this.child = child
    return child
  }

  /** Drop the process and fail everything waiting on it. */
  private break(error: ServiceError): void {
    this.child = null
    this.reader?.close()
    this.reader = null
    this.handshake = null
    this.failAll(error)
  }

  private handleLine(line: string): void {
    let message: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(line)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return
      message = parsed as Record<string, unknown>
    } catch {
      this.options.log?.(`unparsable sidecar message: ${line}`)
      return
    }
    const id = typeof message.id === 'string' ? message.id : ''
    const pending = this.pending.get(id)
    if (pending === undefined) return
    switch (message.type) {
      case 'audio': {
        const frame = decodeFrame(message)
        if (frame === null) return
        if (pending.onFrame === undefined) {
          pending.frames.push(frame)
          return
        }
        try {
          pending.onFrame(frame)
        } catch (error) {
          this.fail(id, error instanceof ServiceError
            ? error
            : new ServiceError('engine-failed', error instanceof Error ? error.message : String(error), error))
        }
        return
      }
      case 'ok':
        this.settle(id, message.result)
        return
      case 'done':
        this.settle(id, {
          frames: pending.frames,
          durationSec: numberOr(message.duration_sec, 0),
          words: message.words,
        })
        return
      case 'err':
        this.fail(id, new ServiceError(
          wireCode(message.code),
          typeof message.message === 'string' ? message.message : 'the sidecar reported an error',
        ))
        return
      default:
        this.options.log?.(`unknown sidecar message type: ${String(message.type)}`)
    }
  }

  private settle(id: string, value: unknown): void {
    const pending = this.pending.get(id)
    if (pending === undefined) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    pending.resolve(value)
  }

  private fail(id: string, error: ServiceError): void {
    const pending = this.pending.get(id)
    if (pending === undefined) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    pending.reject(error)
  }

  private failAll(error: ServiceError): void {
    for (const id of [...this.pending.keys()]) this.fail(id, error)
  }
}

/** Package root, three levels above this module in `lib/node/`. */
export function packageRoot(): string {
  return dirname(dirname(dirname(fileURLToPath(import.meta.url))))
}

/** The sidecar executable name on `platform` (`process.platform` by default). */
export function serviceBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'dsh-ru-tts-service.exe' : 'dsh-ru-tts-service'
}

/**
 * Resolve the sidecar binary: explicit setting, then environment, then the
 * binary shipped with the installed package, then the workspace build. An
 * explicit path is never silently substituted. The `root` parameter lets
 * tests exercise the packaged-binary branch without a real install, and
 * `platform` lets them check the Windows executable name.
 */

export function resolveServicePath(
  configured: string,
  root = packageRoot(),
  platform: NodeJS.Platform = process.platform,
): string {
  const explicit = configured.trim()
  if (explicit !== '') return explicit
  const fromEnv = (process.env.DSH_RU_TTS_SERVICE ?? '').trim()
  if (fromEnv !== '') return fromEnv
  const binary = serviceBinaryName(platform)
  const packaged = join(root, 'bin', binary)
  if (existsSync(packaged)) return packaged
  const release = join(root, 'service', 'target', 'release', binary)
  const debug = join(root, 'service', 'target', 'debug', binary)
  return existsSync(release) || !existsSync(debug) ? release : debug
}

/** Resolve the bundle: explicit setting, environment, then the selected engine's data dir. */
export function resolveBundlePath(configured: string, engine: TtsEngine = DEFAULT_ENGINE): string {
  const explicit = configured.trim()
  if (explicit !== '') return explicit
  const fromEnv = (process.env.DSH_RU_TTS_BUNDLE ?? '').trim()
  if (fromEnv !== '') return fromEnv
  const dataHome = (process.env.XDG_DATA_HOME ?? '').trim() || join(homedir(), '.local', 'share')
  return join(dataHome, 'ruvox', ENGINE_DIRS[engine])
}

let shared: ServiceClient | null = null
let sharedKey = ''

/** Get the process-wide client, replacing it when the configuration changes. */
export function getServiceClient(options: ServiceClientOptions): ServiceClient {
  const key = JSON.stringify([
    options.binary, options.bundleDir, options.engine ?? DEFAULT_ENGINE,
    options.onnxRuntimePath ?? '', options.timeoutMs ?? 0,
  ])
  if (shared === null || key !== sharedKey) {
    shared?.dispose()
    shared = new ServiceClient(options)
    sharedKey = key
  }
  return shared
}

/** Stop the shared client; called when the Host plugin is disposed. */
export async function stopServiceClient(): Promise<void> {
  const client = shared
  shared = null
  sharedKey = ''
  await client?.shutdown()
}
