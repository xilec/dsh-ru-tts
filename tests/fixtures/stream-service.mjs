#!/usr/bin/env node
/**
 * Stub sidecar for the streaming e2e: speaks the real JSON-lines protocol but
 * synthesizes deterministic PCM16 silence-pattern frames without an engine,
 * model bundle or ffmpeg. Stderr carries a short trace of the request.
 */
import { appendFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const RATE = 44100
const FRAME_SAMPLES = RATE / 5
const FRAME_BYTES = FRAME_SAMPLES * 2
const FRAMES = 4

const write = message => { process.stdout.write(`${JSON.stringify(message)}\n`) }
const trace = message => {
  if (process.env.STUB_TRACE !== undefined) appendFileSync(process.env.STUB_TRACE, `${message}\n`)
  process.stderr.write(`${message}\n`)
}
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms) })
/** ffmpeg reported through describe; the route needs it for Opus encoding. */
function ffmpegPath() {
  const explicit = process.env.STUB_FFMPEG
  if (explicit !== undefined && explicit !== '' && existsSync(explicit)) return explicit
  if (process.env.STUB_FORCE_NO_FFMPEG !== undefined) return null
  for (const dir of (process.env.PATH ?? '').split(':')) {
    const candidate = join(dir, 'ffmpeg')
    if (existsSync(candidate)) return candidate
  }
  return null
}

const described = {
  protocol_version: 1,
  service_version: 'stub',
  engine: 'stub-engine',
  ready: true,
  sample_rate: RATE,
  voices: [{ id: 'ru_m5', language: 'ru' }],
  detail: null,
  ffmpeg_path: ffmpegPath(),
}

/** Distinct pattern so frame order and truncation are visible to the test. */
function frame(seq) {
  const bytes = Buffer.alloc(FRAME_BYTES)
  for (let at = 0; at < FRAME_SAMPLES; at += 1) {
    bytes.writeInt16LE(((seq + 1) * 100 + at) % 8000 - 4000, at * 2)
  }
  return bytes.toString('base64')
}

const audio = (id, seq) => write({ type: 'audio', id, seq, format: 'pcm', data: frame(seq) })
const failure = (id, code, message) => write({ type: 'err', id, code, message })

const lines = createInterface({ input: process.stdin })
lines.on('line', (line) => {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  void (async () => {
    switch (request.method) {
      case 'describe':
      case 'warmup':
        write({ type: 'ok', id: request.id, result: described })
        return
      case 'cancel':
        trace(`cancel ${request.target}`)
        return
      case 'shutdown':
        write({ type: 'ok', id: request.id, result: {} })
        setTimeout(() => process.exit(0), 20)
        return
      case 'synthesize':
        break
      default:
        failure(request.id, 'bad-request', 'unknown method')
        return
    }
    trace(`synthesize ${request.id} ${request.stream === true ? 'stream' : 'wav'}`)
    if (request.text === 'config-fail') {
      failure(request.id, 'bundle-missing', 'stub bundle is missing')
      return
    }
    if (request.text === 'before-fail') {
      failure(request.id, 'engine-failed', 'stub failed before audio')
      return
    }
    if (request.text === 'stream-fail') {
      audio(request.id, 0)
      await wait(80)
      failure(request.id, 'engine-failed', 'stub failed mid-stream')
      trace('failed')
      return
    }
    if (request.text === 'stream-hang') {
      audio(request.id, 0)
      trace('hanging')
      return
    }
    for (let seq = 0; seq < FRAMES; seq += 1) {
      await wait(100)
      audio(request.id, seq)
      trace(`frame ${seq}`)
    }
    write({ type: 'done', id: request.id, duration_sec: 0.8 })
    trace('done')
  })().catch((error) => {
    failure(request.id, 'engine-failed', error instanceof Error ? error.message : String(error))
  })
})
