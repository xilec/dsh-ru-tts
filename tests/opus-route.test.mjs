import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createOpusStreamHandler } from '../lib/node/opus-route.js'

const settings = () => ({
  servicePath: '/stub', bundlePath: '/bundle', onnxRuntimePath: '', voice: 'ru_m5',
  maxChars: 4000, timeoutMs: 1000,
})

function request(body, method = 'POST') {
  const chunks = body === undefined ? [] : [typeof body === 'string' ? body : JSON.stringify(body)]
  const req = Readable.from(chunks)
  req.method = method
  return req
}

function response() {
  const res = new EventEmitter()
  res.statusCode = 0
  res.headers = {}
  res.body = []
  res.writableEnded = false
  res.destroyed = false
  res.setHeader = (name, value) => { res.headers[name.toLowerCase()] = value }
  res.write = (chunk) => { res.body.push(Buffer.from(chunk)); return true }
  res.end = (chunk) => {
    if (chunk !== undefined && chunk !== null) res.body.push(Buffer.from(chunk))
    res.writableEnded = true
    res.emit('finish')
    return res
  }
  res.destroy = () => {
    res.destroyed = true
    res.emit('close')
    return res
  }
  return res
}

function settled(res) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the handler did not settle')), 3000)
    const done = () => { clearTimeout(timer); resolve() }
    res.once('finish', done)
    res.once('close', done)
  })
}

function encoder({ exitCode = 0, diagnostics = '' } = {}) {
  const stdout = new EventEmitter()
  stdout.pause = () => undefined
  stdout.resume = () => undefined
  return {
    stdout,
    writes: [],
    ended: false,
    kills: 0,
    write(chunk) { this.writes.push(Buffer.from(chunk)); return true },
    end() { this.ended = true },
    kill() { this.kills += 1 },
    diagnostics,
    async waitForExit() { return exitCode },
    emit(bytes) { stdout.emit('data', Buffer.from(bytes)) },
  }
}

function client(overrides = {}) {
  return {
    describe: async () => ({
      sampleRate: 44100, ffmpegPath: '/usr/bin/ffmpeg',
      voices: [{ id: 'ru_m5', language: 'ru' }],
    }),
    synthesizeStream: async () => ({ durationSec: 0.2 }),
    ...overrides,
  }
}

async function run(handler, req, res) {
  const done = settled(res)
  handler(req, res)
  await done
  return res
}

test('the Opus route rejects other methods and malformed bodies like synthesize', async () => {
  const calls = []
  const handler = createOpusStreamHandler(settings, {
    client: client({ describe: async () => { calls.push('describe'); return { sampleRate: 44100 } } }),
  })
  for (const [req, status] of [
    [request({}, 'GET'), 405],
    [request(undefined), 400],
    [request('[]'), 400],
    [request('x'.repeat(1024 * 1024 + 1)), 400],
    [request({ text: '  ' }), 400],
  ]) {
    const res = await run(handler, req, response())
    assert.equal(res.statusCode, status)
    assert.equal(JSON.parse(Buffer.concat(res.body).toString('utf8')).error.code, 'bad-request')
  }
  assert.deepEqual(calls, [])
})

test('the route writes WebM headers and forwards encoded bytes as they arrive', async () => {
  const active = encoder()
  const seen = []
  const handler = createOpusStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume) => {
        seen.push(synthesis)
        active.emit([0x1a, 0x45, 0xdf, 0xa3])
        consume(Uint8Array.from([1, 2, 3, 4]))
        active.emit([0xab, 0xcd])
        return { durationSec: 0.2 }
      },
    }),
    encoderFactory: () => active,
  })
  const res = await run(handler, request({ text: '# Привет\n\n**мир**', voice: 'ru_f1' }), response())
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'audio/webm; codecs=opus')
  assert.equal(res.headers['x-sample-rate'], '44100')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.deepEqual(Buffer.concat(res.body), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0xab, 0xcd]))
  assert.deepEqual(seen, [{ text: 'Привет\nмир', voice: 'ru_f1', codeBlockMode: 'brief', englishReading: 'auto' }])
  assert.deepEqual(active.writes, [Buffer.from([1, 2, 3, 4])])
  assert.equal(active.ended, true)
})

test('a document request forwards plain text whole', async () => {
  const active = encoder()
  const seen = []
  const handler = createOpusStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume) => {
        seen.push(synthesis)
        active.emit([0x1a, 0x45])
        consume(Uint8Array.from([1]))
        return { durationSec: 0.1 }
      },
    }),
    encoderFactory: () => active,
  })
  const text = `# ${'a'.repeat(5000)}`
  const res = await run(handler, request({ text, voice: 'ru_f1', format: 'text', budget: 'document' }), response())
  assert.equal(res.statusCode, 200)
  // The document travels whole, one request-sized chunk at a time.
  assert.equal(seen.map(synthesis => synthesis.text).join(''), text)
})

test('an unknown budget is refused before synthesis starts', async () => {
  let calls = 0
  const handler = createOpusStreamHandler(settings, {
    client: client({ synthesizeStream: async () => { calls += 1; return { durationSec: 0.1 } } }),
    encoderFactory: () => encoder(),
  })
  const res = await run(handler, request({ text: 'Привет', budget: 'forever' }), response())
  assert.equal(res.statusCode, 400)
  assert.equal(calls, 0)
})

test('a missing encoder fails before headers with the configured status', async () => {
  const handler = createOpusStreamHandler(settings, {
    client: client({
      describe: async () => ({ sampleRate: 44100, ffmpegPath: null, voices: [{ id: 'ru_m5', language: 'ru' }] }),
    }),
  })
  const res = await run(handler, request({ text: 'Привет' }), response())
  assert.equal(res.statusCode, 503)
  assert.deepEqual(JSON.parse(Buffer.concat(res.body).toString('utf8')), {
    error: { code: 'encoder-missing', message: JSON.parse(Buffer.concat(res.body).toString('utf8')).error.message },
  })
})

test('a client disconnect cancels the sidecar and kills the encoder', async () => {
  const active = encoder()
  const res = response()
  let cancelled = false
  const handler = createOpusStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume, signal) => {
        signal.addEventListener('abort', () => { cancelled = true }, { once: true })
        active.emit([1, 2])
        res.emit('close')
        await new Promise(resolve => { setTimeout(resolve, 10) })
        return { durationSec: 0 }
      },
    }),
    encoderFactory: () => active,
  })
  await run(handler, request({ text: 'Привет' }), res)
  assert.equal(cancelled, true)
  assert.ok(active.kills > 0)
  assert.equal(res.writableEnded, false)
})

test('an encoder failure after the first bytes truncates the body', async () => {
  const active = encoder({ exitCode: 1, diagnostics: 'ffmpeg broke' })
  const handler = createOpusStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume) => {
        active.emit([7, 7])
        return { durationSec: 0 }
      },
    }),
    encoderFactory: () => active,
  })
  const res = await run(handler, request({ text: 'Привет' }), response())
  assert.equal(res.statusCode, 200)
  assert.equal(res.writableEnded, false)
  assert.equal(res.destroyed, true)
  assert.deepEqual(Buffer.concat(res.body), Buffer.from([7, 7]))
  assert.ok(active.kills > 0)
})
