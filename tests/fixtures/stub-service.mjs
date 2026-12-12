#!/usr/bin/env node
/**
 * Stub of `dsh-ru-tts-service` for the Host-side protocol test.
 *
 * Speaks the same newline-delimited JSON as the real sidecar (snake_case
 * payloads, `audio` + `done` frames) but loads no model, so it runs anywhere:
 * the test spawns it through `ServiceClient` exactly like the real binary.
 *
 * Behaviour knobs (environment):
 * - `STUB_PROTOCOL` — the `protocol_version` it reports (default 1);
 * - `--engine <choice>` — reported as `gigaedge-tts` or `terattsv2-distilled`;
 * - `STUB_COLD` — start with `ready: false` and no voices, like a process that
 *   has not loaded the bundle yet; `warmup` and `synthesize` load it.
 *
 * Special texts: `fail` answers with an engine error, `bad-code` answers with
 * an error code the plugin does not know, `hang` never answers (so the client
 * times out and cancels it), `crash` exits mid-request.
 */
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const lines = createInterface({ input: process.stdin })

const protocolVersion = Number.parseInt(process.env.STUB_PROTOCOL ?? '1', 10)
const ffmpegPath = process.env.STUB_FFMPEG ?? ''
const coldStart = process.env.STUB_COLD === '1'
const engineArgIndex = process.argv.indexOf('--engine')
const engineArg = engineArgIndex === -1 ? '' : process.argv[engineArgIndex + 1] ?? ''
const engineId = engineArg === 'teratts' ? 'terattsv2-distilled' : 'gigaedge-tts'
let warmed = false

/** Request ids that were asked to hang, so `cancel` can find them. */
const hanging = new Set()

/** Minimal canonical WAV: 44-byte header plus 100 ms of 44.1 kHz silence. */
function wav() {
  const dataBytes = 44_100 * 2 * 0.1
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + dataBytes, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(44_100, 24)
  header.writeUInt32LE(44_100 * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(dataBytes, 40)
  return Buffer.concat([header, Buffer.alloc(dataBytes)])
}

/** The engine description, honouring the cold-start knob. */
function described() {
  const ready = !coldStart || warmed
  return {
    protocol_version: protocolVersion,
    service_version: '0.0.0-stub',
    engine: engineId,
    ready,
    sample_rate: 44_100,
    voices: ready ? [{ id: 'ru-default', language: 'ru' }] : [],
    detail: ready ? null : 'model bundle is not loaded; expected at /nonexistent-bundle',
    ffmpeg_path: ffmpegPath === '' ? null : ffmpegPath,
  }
}

lines.on('line', async (line) => {
  const request = JSON.parse(line)
  // The test reads the order from stderr: the handshake must come first.
  process.stderr.write(`method ${request.method}\n`)
  const reply = (message) => { process.stdout.write(`${JSON.stringify(message)}\n`) }
  switch (request.method) {
    case 'describe':
      reply({ type: 'ok', id: request.id, result: described() })
      return
    case 'warmup':
      warmed = true
      reply({ type: 'ok', id: request.id, result: described() })
      return
    case 'synthesize': {
      const countFile = process.env.STUB_COUNT_FILE ?? ''
      if (countFile !== '') appendFileSync(countFile, 'x')
      const delay = Number(process.env.STUB_SYNTHESIS_DELAY_MS ?? 0)
      if (delay > 0) await new Promise((resolve) => { setTimeout(resolve, delay) })
      if (request.text === 'crash') {
        process.exit(3)
      }
      if (request.text === 'fail') {
        reply({ type: 'err', id: request.id, code: 'engine-failed', message: 'stub failure' })
        return
      }
      if (request.text === 'bad-code') {
        reply({ type: 'err', id: request.id, code: 'invented-code', message: 'stub invented a code' })
        return
      }
      if (request.text === 'hang') {
        // No answer at all: the client must time out and ask for a cancel.
        hanging.add(request.id)
        return
      }
      if (request.text === 'stream-fail') {
        warmed = true
        reply({ type: 'audio', id: request.id, seq: 0, format: 'pcm', data: Buffer.alloc(64).toString('base64') })
        reply({ type: 'err', id: request.id, code: 'engine-failed', message: 'stub stream failure' })
        return
      }
      if (request.text === 'stream-hang') {
        warmed = true
        reply({ type: 'audio', id: request.id, seq: 0, format: 'pcm', data: Buffer.alloc(64).toString('base64') })
        hanging.add(request.id)
        return
      }
      warmed = true
      if (request.stream === true) {
        for (const [seq, size] of [64, 96].entries()) {
          // The pause keeps the first frame ahead of the second on the wire, so
          // a consumer can observe the stream before the terminal marker.
          reply({ type: 'audio', id: request.id, seq, format: 'pcm', data: Buffer.alloc(size).toString('base64') })
        }
        reply({
          type: 'done',
          id: request.id,
          duration_sec: 0.2,
          ...(request.text === 'timed'
            ? { words: [
              { start: 0.1, end: 0.3, start_char: 0, end_char: 5 },
              // Overlaps the previous word: the client must drop it.
              { start: 0.3, end: 0.4, start_char: 2, end_char: 6 },
            ] }
            : {}),
        })
        return
      }
      reply({
        type: 'audio',
        id: request.id,
        seq: 0,
        format: 'wav',
        data: wav().toString('base64'),
      })
      reply({ type: 'done', id: request.id, duration_sec: 0.1 })
      return
    }
    case 'cancel': {
      const cancelled = hanging.delete(request.target)
      process.stderr.write(`cancel ${request.target}: ${cancelled ? 'running' : 'unknown'}\n`)
      reply({ type: 'ok', id: request.id, result: { cancelled } })
      return
    }
    case 'shutdown':
      reply({ type: 'ok', id: request.id, result: null })
      process.exit(0)
      return
    default:
      reply({ type: 'err', id: request.id, code: 'bad-request', message: `unknown method ${request.method}` })
  }
})
