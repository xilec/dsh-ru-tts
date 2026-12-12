/**
 * The Host-side sidecar client against a stub process that speaks the real
 * wire format: request/response matching, audio decoding, error codes, the
 * protocol handshake, cold starts, timeouts with cancellation, and crash
 * recovery. No model, bundle or ONNX Runtime involved.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { ServiceClient, ServiceError } from '../lib/node/service.js'

const stub = join(process.cwd(), 'tests', 'fixtures', 'stub-service.mjs')

/**
 * Split captured stderr chunks into lines.
 *
 * The child writes several lines per chunk, so a chunk-level filter would miss
 * a line that shares a chunk with another one.
 * @param {string[]} chunks - raw stderr chunks.
 * @returns the non-empty lines.
 */
function logLines(chunks) {
  return chunks.flatMap(chunk => chunk.split('\n')).filter(line => line !== '')
}

/**
 * Build a client bound to the stub script instead of the Rust binary.
 * @param {object} [overrides] - client option overrides.
 * @returns the client.
 */
function client(overrides = {}) {
  return new ServiceClient({
    binary: process.execPath,
    binaryArgs: [stub],
    bundleDir: '/nonexistent-bundle',
    timeoutMs: 10_000,
    ...overrides,
  })
}

/** Read a WAV's ASCII marker at a byte offset. */
function ascii(bytes, start, end) {
  return Buffer.from(bytes.subarray(start, end)).toString('ascii')
}

test('the selected engine reaches the sidecar command line', async () => {
  const giga = client()
  const tera = client({ engine: 'teratts' })
  try {
    assert.equal((await giga.describe()).engine, 'gigaedge-tts')
    assert.equal((await tera.describe()).engine, 'terattsv2-distilled')
  } finally {
    giga.dispose()
    tera.dispose()
  }
})

test('describe: engine identity, voices and protocol revision', async () => {
  const service = client()
  try {
    const described = await service.describe()
    assert.equal(described.protocolVersion, 1)
    assert.equal(described.engine, 'gigaedge-tts')
    assert.equal(described.ready, true)
    assert.equal(described.sampleRate, 44_100)
    assert.deepEqual(described.voices, [{ id: 'ru-default', language: 'ru' }])
    assert.equal(described.detail, null)
    assert.equal(described.ffmpegPath, null)
  } finally {
    service.dispose()
  }
})

test('synthesize: handshake first, then the WAV frame and duration', async () => {
  const log = []
  const service = client({ log: line => log.push(line) })
  try {
    const result = await service.synthesize({ text: 'Привет', voice: 'ru-default' })
    assert.equal(ascii(result.wav, 0, 4), 'RIFF')
    assert.equal(ascii(result.wav, 8, 12), 'WAVE')
    assert.equal(result.wav.length, 44 + 44_100 * 2 * 0.1)
    assert.equal(result.durationSec, 0.1)
    // The method line is written before the reply, but stderr delivery can
    // trail the stdout answer: give it a moment before reading the order.
    await new Promise(resolve => setTimeout(resolve, 100))
    const methods = logLines(log).filter(line => line.startsWith('method ')).map(line => line.slice('method '.length))
    assert.deepEqual(methods.slice(0, 2), ['describe', 'synthesize'])
  } finally {
    service.dispose()
  }
})

test('synthesize: an err frame becomes a coded ServiceError', async () => {
  const service = client()
  try {
    await assert.rejects(
      () => service.synthesize({ text: 'fail', voice: 'ru-default' }),
      (error) => error instanceof ServiceError && error.code === 'engine-failed' && error.message === 'stub failure',
    )
  } finally {
    service.dispose()
  }
})

test('an unknown error code degrades to engine-failed', async () => {
  const service = client()
  try {
    await assert.rejects(
      () => service.synthesize({ text: 'bad-code', voice: 'ru-default' }),
      (error) => error instanceof ServiceError && error.code === 'engine-failed',
    )
  } finally {
    service.dispose()
  }
})

test('a protocol mismatch fails the first engine call with unsupported', async () => {
  const service = client({ env: { STUB_PROTOCOL: '2' } })
  try {
    await assert.rejects(
      () => service.synthesize({ text: 'Привет', voice: 'ru-default' }),
      (error) => error instanceof ServiceError && error.code === 'unsupported',
    )
  } finally {
    service.dispose()
  }
})

test('a cold sidecar reports no voices and warmup loads them', async () => {
  const service = client({ env: { STUB_COLD: '1' } })
  try {
    const cold = await service.describe()
    assert.equal(cold.ready, false)
    assert.deepEqual(cold.voices, [])
    assert.match(cold.detail, /not loaded/)
    const warm = await service.warmup()
    assert.equal(warm.ready, true)
    assert.deepEqual(warm.voices, [{ id: 'ru-default', language: 'ru' }])
  } finally {
    service.dispose()
  }
})

test('a timeout rejects the request and asks the engine to cancel it', async () => {
  const log = []
  const service = client({ timeoutMs: 300, log: line => log.push(line) })
  try {
    await assert.rejects(
      () => service.synthesize({ text: 'hang', voice: 'ru-default' }),
      (error) => error instanceof ServiceError && error.code === 'timeout',
    )
    // The cancel is fire-and-forget; give the stub a moment to log it.
    await new Promise(resolve => setTimeout(resolve, 200))
    const cancels = logLines(log).filter(line => line.startsWith('cancel '))
    assert.equal(cancels.length, 1, `expected exactly one cancel, got ${JSON.stringify(logLines(log))}`)
    assert.match(cancels[0], /running/, 'the cancel must target the running synthesis')
  } finally {
    service.dispose()
  }
})

test('a crashed sidecar fails the request and is respawned on the next one', async () => {
  const service = client()
  try {
    await assert.rejects(
      () => service.synthesize({ text: 'crash', voice: 'ru-default' }),
      (error) => error instanceof ServiceError && error.code === 'service-not-found',
    )
    const described = await service.describe()
    assert.equal(described.ready, true)
  } finally {
    service.dispose()
  }
})

test('cancelSynthesis: signals a running process and reports an unstarted one', async () => {
  const service = client()
  try {
    assert.equal(await service.cancelSynthesis('no-such-request'), false)
    await service.describe()
    assert.equal(await service.cancelSynthesis('no-such-request'), true)
  } finally {
    service.dispose()
  }
})

test('shutdown: a hung synthesis is rejected instead of left pending', async () => {
  const service = client()
  const pending = service.synthesize({ text: 'hang', voice: 'ru-default' })
    .then(() => null, error => error)
  try {
    await new Promise(resolve => setTimeout(resolve, 100))
    await service.shutdown()
    const error = await pending
    assert.ok(error instanceof ServiceError, `expected a rejection, got ${String(error)}`)
    assert.equal(error.code, 'shutting-down')
  } finally {
    service.dispose()
  }
})

test('synthesizeStream: frames arrive before the terminal marker', async () => {
  const service = client()
  try {
    const frames = []
    const summary = await service.synthesizeStream(
      { text: 'Привет', voice: 'ru-default' },
      chunk => { frames.push(chunk.length) },
    )
    assert.deepEqual(frames, [64, 96])
    assert.equal(summary.durationSec, 0.2)
  } finally {
    service.dispose()
  }
})


test('synthesizeStream: terminal word timings are parsed and validated', async () => {
  const service = client()
  try {
    const summary = await service.synthesizeStream({ text: 'timed', voice: 'ru-default' }, () => {})
    assert.equal(summary.durationSec, 0.2)
    assert.deepEqual(summary.words, [{ start: 0.1, end: 0.3, startChar: 0, endChar: 5 }])
  } finally {
    service.dispose()
  }
})

test('synthesizeStream: a done without words yields an empty list', async () => {
  const service = client()
  try {
    const summary = await service.synthesizeStream({ text: 'Привет', voice: 'ru-default' }, () => {})
    assert.deepEqual(summary.words, [])
  } finally {
    service.dispose()
  }
})

test('synthesizeStream: a mid-stream failure rejects after the frames it sent', async () => {
  const service = client()
  try {
    const frames = []
    await assert.rejects(
      service.synthesizeStream({ text: 'stream-fail', voice: 'ru-default' }, chunk => { frames.push(chunk.length) }),
      error => error instanceof ServiceError && error.code === 'engine-failed',
    )
    assert.deepEqual(frames, [64])
  } finally {
    service.dispose()
  }
})

test('synthesizeStream: aborting cancels the engine', async () => {
  const log = []
  const service = client({ log: line => { log.push(line) } })
  try {
    const controller = new AbortController()
    const frames = []
    await assert.rejects(
      service.synthesizeStream(
        { text: 'stream-hang', voice: 'ru-default' },
        (chunk) => {
          frames.push(chunk.length)
          controller.abort()
        },
        controller.signal,
      ),
      error => error instanceof ServiceError && error.code === 'cancelled',
    )
    assert.deepEqual(frames, [64])
    await new Promise(resolve => setTimeout(resolve, 300))
    assert.ok(log.join('\n').includes('cancel '), log.join(' | '))
  } finally {
    service.dispose()
  }
})


test('describe: ffmpeg path comes from the sidecar, not the plugin PATH', async () => {
  const service = client({ env: { STUB_FFMPEG: '/opt/ffmpeg/bin/ffmpeg' } })
  try {
    const described = await service.describe()
    assert.equal(described.ffmpegPath, '/opt/ffmpeg/bin/ffmpeg')
  } finally {
    service.dispose()
  }
})
