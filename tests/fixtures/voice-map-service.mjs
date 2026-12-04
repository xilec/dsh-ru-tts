#!/usr/bin/env node
/**
 * Stub sidecar for the model voice map e2e: records each full synthesis request
 * so the test can compare the effective settings two models receive. No engine,
 * model bundle or audio decoder is involved.
 */
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const write = message => { process.stdout.write(`${JSON.stringify(message)}\n`) }
const trace = message => {
  if (process.env.STUB_TRACE !== undefined) appendFileSync(process.env.STUB_TRACE, `${message}\n`)
}

const described = {
  protocol_version: 1,
  service_version: 'stub',
  engine: 'stub-engine',
  ready: true,
  sample_rate: 44100,
  voices: [{ id: 'ru_m5', language: 'ru' }, { id: 'ru_f1', language: 'ru' }],
  detail: null,
  ffmpeg_path: null,
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let request
  try { request = JSON.parse(line) } catch { return }
  switch (request.method) {
    case 'describe':
    case 'warmup':
      write({ type: 'ok', id: request.id, result: described })
      return
    case 'synthesize':
      trace(JSON.stringify(request))
      if (request.stream === true) {
        write({ type: 'audio', id: request.id, seq: 0, format: 'pcm', data: Buffer.from([1, 2]).toString('base64') })
      } else {
        write({ type: 'audio', id: request.id, seq: 0, format: 'wav', data: Buffer.from('RIFFfake').toString('base64') })
      }
      write({ type: 'done', id: request.id, duration_sec: 0.01 })
      return
    case 'shutdown':
      write({ type: 'ok', id: request.id, result: {} })
      setTimeout(() => process.exit(0), 10)
      return
    default:
      write({ type: 'err', id: request.id, code: 'bad-request', message: 'unknown method' })
  }
})
