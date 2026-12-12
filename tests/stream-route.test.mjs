import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createStreamHandler } from '../lib/node/index.js'
import { ServiceError } from '../lib/node/service.js'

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

function client(overrides = {}) {
  return {
    describe: async () => ({ sampleRate: 44100, voices: [{ id: 'ru_m5', language: 'ru' }] }),
    synthesizeStream: async () => ({ durationSec: 0.2 }),
    ...overrides,
  }
}

async function run(handler, req, res) {
  const settledPromise = settled(res)
  handler(req, res)
  await settledPromise
  return res
}

test('stream route rejects other methods and malformed bodies like synthesize', async () => {
  const calls = []
  const handler = createStreamHandler(settings, {
    client: client({
      describe: async () => { calls.push('describe'); return { sampleRate: 44100 } },
    }),
  })
  for (const [req, status, code] of [
    [request({}, 'GET'), 405, 'bad-request'],
    [request(undefined), 400, 'bad-request'],
    [request('[]'), 400, 'bad-request'],
    [request('x'.repeat(1024 * 1024 + 1)), 400, 'bad-request'],
    [request({ text: '  ' }), 400, 'bad-request'],
  ]) {
    const res = await run(handler, req, response())
    assert.equal(res.statusCode, status)
    assert.deepEqual(JSON.parse(Buffer.concat(res.body).toString('utf8')), {
      error: { code, message: JSON.parse(Buffer.concat(res.body).toString('utf8')).error.message },
    })
  }
  assert.deepEqual(calls, [])
})

test('stream route writes audio/l16 headers and forwards PCM frames in order', async () => {
  const seen = []
  const handler = createStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume) => {
        seen.push(synthesis)
        consume(Uint8Array.from([1, 2, 3, 4]))
        consume(Uint8Array.from([5, 6]))
        return { durationSec: 0.2 }
      },
    }),
  })
  const res = await run(handler, request({ text: '# Привет\n\n**мир**', voice: 'ru_f1' }), response())
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'audio/l16;rate=44100;channels=1')
  assert.equal(res.headers['x-sample-rate'], '44100')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.deepEqual(Buffer.concat(res.body), Buffer.from([1, 2, 3, 4, 5, 6]))
  assert.deepEqual(seen, [{ text: 'Привет\nмир', voice: 'ru_f1', codeBlockMode: 'brief', englishReading: 'auto' }])
})

test('a document request forwards plain text whole and unclamped', async () => {
  const seen = []
  const text = `# ${'a'.repeat(5000)}`
  const handler = createStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume) => {
        seen.push(synthesis)
        consume(Uint8Array.from([1]))
        return { durationSec: 0.1 }
      },
    }),
  })
  const res = await run(handler, request({ text, voice: 'ru_f1', format: 'text', budget: 'document' }), response())
  assert.equal(res.statusCode, 200)
  // The document travels whole, one request-sized chunk at a time.
  assert.equal(seen.map(synthesis => synthesis.text).join(''), text)
})

test('an unknown format or budget is refused before the sidecar is contacted', async () => {
  let calls = 0
  const handler = createStreamHandler(settings, {
    client: client({ synthesizeStream: async () => { calls += 1; return { durationSec: 0.1 } } }),
  })
  const badFormat = await run(handler, request({ text: 'Привет', format: 'html' }), response())
  assert.equal(badFormat.statusCode, 400)
  const badBudget = await run(handler, request({ text: 'Привет', budget: 'forever' }), response())
  assert.equal(badBudget.statusCode, 400)
  assert.equal(calls, 0)
})

test('a failure before the first frame uses the synthesize status and code', async () => {
  const handler = createStreamHandler(settings, {
    client: client({
      synthesizeStream: async () => { throw new ServiceError('bundle-missing', 'bundle is gone') },
    }),
  })
  const res = await run(handler, request({ text: 'Привет' }), response())
  assert.equal(res.statusCode, 503)
  assert.deepEqual(JSON.parse(Buffer.concat(res.body).toString('utf8')), {
    error: { code: 'bundle-missing', message: 'bundle is gone' },
  })
  assert.equal(res.headers['x-sample-rate'], undefined)
})

test('a failure after the first frame ends the body without a complete stream', async () => {
  const handler = createStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume) => {
        consume(Uint8Array.from([1, 2, 3, 4]))
        throw new ServiceError('engine-failed', 'the engine broke')
      },
    }),
  })
  const res = await run(handler, request({ text: 'Привет' }), response())
  assert.equal(res.statusCode, 200)
  assert.equal(res.destroyed, true)
  assert.equal(res.writableEnded, false)
  assert.deepEqual(Buffer.concat(res.body), Buffer.from([1, 2, 3, 4]))
})

test('a client disconnect cancels the sidecar instead of finishing the stream', async () => {
  let cancellations = 0
  const res = response()
  const handler = createStreamHandler(settings, {
    client: client({
      synthesizeStream: async (synthesis, consume, signal) => {
        signal.addEventListener('abort', () => { cancellations += 1 }, { once: true })
        consume(Uint8Array.from([9, 9]))
        res.emit('close')
        await new Promise(resolve => setTimeout(resolve, 10))
        throw new ServiceError('cancelled', 'the request was cancelled')
      },
    }),
  })
  await run(handler, request({ text: 'Привет' }), res)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(cancellations, 1)
  assert.equal(res.destroyed, true)
  assert.equal(res.writableEnded, false)
  assert.deepEqual(Buffer.concat(res.body), Buffer.from([9, 9]))
})
