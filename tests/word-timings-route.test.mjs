/**
 * `POST /api/ru-tts/word-timings`: guards, cache hits, joins with the encoded
 * route's in-flight synthesis and the 204 answer that marks the first word. Bundle
 * and cache state live in scratch directories; no sidecar is started.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { InFlightTakes } from '../lib/node/inflight-takes.js'
import { createWordTimingsHandler } from '../lib/node/word-timings-route.js'
import { takeKeyFor } from '../lib/node/take-key.js'
import { resolveEngineConfig } from '../lib/node/tts.js'

const MANIFEST = JSON.stringify({
  model_id: 'stub-model', model_version: 'v1', upstream_revision: 'rev-1', sample_rate: 44100,
})
const TIMINGS = {
  text: 'Привет мир',
  words: [
    { start: 0.1, end: 0.4, startChar: 0, endChar: 6 },
    { start: 0.4, end: 0.7, startChar: 7, endChar: 9 },
  ],
}

/** A scratch bundle so the route can derive the same key as the encoded route. */
async function bundle(t) {
  await mkdir(new URL('../tmp/', import.meta.url), { recursive: true })
  const dir = await mkdtemp(new URL('../tmp/word-timings-bundle-', import.meta.url))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'manifest.json'), MANIFEST)
  return dir
}

const settingsFor = dir => () => ({
  servicePath: '/stub', bundlePath: dir, onnxRuntimePath: '', voice: 'ru_m5',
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
  res.write = (chunk) => {
    if (chunk !== undefined && chunk !== null) res.body.push(Buffer.from(chunk))
    res.emit('write')
    return true
  }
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

async function run(handler, req, res) {
  const done = settled(res)
  handler(req, res)
  await done
  return res
}

function bodyOf(res) {
  return res.body.length === 0 ? null : JSON.parse(Buffer.concat(res.body).toString('utf8'))
}

/** Parse the NDJSON lines of a streamed timings answer. */
function linesOf(res) {
  return Buffer.concat(res.body).toString('utf8')
    .split('\n')
    .filter(line => line !== '')
    .map(line => JSON.parse(line))
}

test('the timings route rejects other methods and malformed bodies', async () => {
  const cache = { getTimings: async () => null }
  const handler = createWordTimingsHandler(settingsFor('/nonexistent'), { cache })
  for (const [req, status] of [
    [request({}, 'GET'), 405],
    [request(undefined), 400],
    [request('[]'), 400],
    [request({ text: '  ' }), 400],
  ]) {
    const res = await run(handler, req, response())
    assert.equal(res.statusCode, status)
    assert.equal(bodyOf(res).error.code, 'bad-request')
  }
})

test('an uncacheable bundle and a cold miss both answer 204', async t => {
  const emptyCache = { getTimings: async () => null }
  const missingBundle = await run(createWordTimingsHandler(settingsFor('/nonexistent'), {
    cache: emptyCache,
    takes: { subscribe: () => null },
  }), request({ text: 'Привет' }), response())
  assert.equal(missingBundle.statusCode, 204)
  assert.equal(missingBundle.body.length, 0)

  const dir = await bundle(t)
  const cold = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: emptyCache,
    takes: { subscribe: () => null },
  }), request({ text: 'Привет' }), response())
  assert.equal(cold.statusCode, 204)
  assert.equal(cold.headers['cache-control'], 'no-store')
})

test('stored timings answer without touching the in-flight table', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир', voice: 'ru_f1' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), {
    text: requestBody.text, voice: requestBody.voice,
  })
  assert.notEqual(take, null)
  const res = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async key => key === take.key ? TIMINGS : null },
    takes: { subscribe: () => { throw new Error('must not join') } },
  }), request(requestBody), response())
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(res.headers['content-type'], 'application/x-ndjson; charset=utf-8')
  assert.deepEqual(linesOf(res), [{ ...TIMINGS, complete: true }])
})

test('a document request keys the take the same way the encoded route does', async t => {
  const dir = await bundle(t)
  const requestBody = { text: '# Привет\n\n**мир**', format: 'text', budget: 'document' }
  // The encoded route parses the same body through the shared reader.
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), requestBody)
  assert.notEqual(take, null)
  let asked = null
  const res = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async key => { asked = key; return key === take.key ? TIMINGS : null } },
    takes: { subscribe: () => { throw new Error('must not join') } },
  }), request(requestBody), response())
  assert.equal(asked, take.key, 'format and budget reach the key')
  assert.equal(res.statusCode, 200)
  assert.deepEqual(linesOf(res), [{ ...TIMINGS, complete: true }])
})

test('an undeclared budget is refused before the cache is asked', async t => {
  const dir = await bundle(t)
  let asked = 0
  const res = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => { asked += 1; return null } },
    takes: { subscribe: () => null },
  }), request({ text: 'Привет', budget: 'session' }), response())
  assert.equal(res.statusCode, 400)
  assert.equal(bodyOf(res).error.code, 'bad-request')
  assert.equal(asked, 0)
})

test('a request joins the in-flight take and releases its stake', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const keys = []
  let releases = 0
  const res = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes: {
      subscribe: key => {
        keys.push(key)
        return {
          value: Promise.resolve({ sampleRate: 44100, data: Buffer.alloc(0), timings: TIMINGS }),
          onProgress: () => () => {},
          release: () => { releases += 1 },
        }
      },
    },
  }), request(requestBody), response())
  assert.deepEqual(keys, [take.key])
  assert.equal(releases, 1)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(linesOf(res), [{ ...TIMINGS, complete: true }])
})

test('a failed in-flight synthesis answers 204 and still releases', async t => {
  const dir = await bundle(t)
  let releases = 0
  const res = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes: {
      subscribe: () => ({
        value: Promise.reject(new Error('engine failed')),
        onProgress: () => () => {},
        release: () => { releases += 1 },
      }),
    },
  }), request({ text: 'Привет' }), response())
  assert.equal(res.statusCode, 204)
  assert.equal(releases, 1)
})


test('an unexpected cache failure answers 500 instead of a silent 204', async t => {
  const dir = await bundle(t)
  const res = await run(createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => { throw new Error('disk on fire') } },
    takes: { subscribe: () => null },
  }), request({ text: 'Привет мир' }), response())
  assert.equal(res.statusCode, 500)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(bodyOf(res).error.code, 'internal')
})
/** Wait for the next chunk the handler writes to a response. */
function nextWrite(res) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the response received no line')), 3000)
    const done = () => { clearTimeout(timer); resolve() }
    res.once('write', done)
    res.once('finish', done)
  })
}

/** A gate the test opens when it wants the shared work to finish. */
function gated() {
  let resolve
  let reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

test('an in-flight take streams partial timings before it finishes', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const gate = gated()
  let publish = null
  let subscribed
  const ready = new Promise(resolve => { subscribed = resolve })
  const res = response()
  const done = settled(res)
  const handler = createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes: {
      subscribe: () => {
        subscribed()
        return {
          value: gate.promise,
          onProgress: listener => { publish = listener; return () => {} },
          release: () => {},
        }
      },
    },
  })
  handler(request(requestBody), res)
  // The handler subscribes only after the cache miss resolves.
  await ready
  assert.notEqual(take, null)
  assert.notEqual(publish, null)
  const partial = { text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false }
  const firstLine = nextWrite(res)
  publish(partial)
  await firstLine
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'application/x-ndjson; charset=utf-8')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.deepEqual(linesOf(res), [partial], 'the first chunk is visible before the take ends')
  publish({ ...TIMINGS, complete: true })
  await done
  assert.deepEqual(linesOf(res), [partial, { ...TIMINGS, complete: true }])
})

test('a late subscriber replays the latest cumulative timings', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const takes = new InFlightTakes()
  const gate = gated()
  const leader = takes.join(take.key, (signal, publish) => {
    publish({ text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false })
    return gate.promise
  })
  const res = response()
  const done = settled(res)
  const firstLine = nextWrite(res)
  createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes,
  })(request(requestBody), res)
  await firstLine
  assert.deepEqual(linesOf(res), [{ text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false }])
  gate.resolve({ sampleRate: 44100, data: Buffer.alloc(0), timings: TIMINGS })
  await done
  leader.release()
  assert.equal(takes.size, 0)
  assert.deepEqual(linesOf(res), [
    { text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false },
    { ...TIMINGS, complete: true },
  ])
})

test('a failed synthesis after a partial line ends the stream incomplete', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const takes = new InFlightTakes()
  const gate = gated()
  const leader = takes.join(take.key, (signal, publish) => {
    publish({ text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false })
    return gate.promise
  })
  const res = response()
  const done = settled(res)
  const firstLine = nextWrite(res)
  createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes,
  })(request(requestBody), res)
  await firstLine
  gate.reject(new Error('engine failed'))
  await done
  leader.release()
  assert.equal(res.statusCode, 200)
  assert.deepEqual(linesOf(res), [{ text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false }])
})

test('a completed take without any word answers 204', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const takes = new InFlightTakes()
  const gate = gated()
  const leader = takes.join(take.key, () => gate.promise)
  let subscribed
  const ready = new Promise(resolve => { subscribed = resolve })
  const res = response()
  const done = settled(res)
  createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes: {
      subscribe: key => {
        const shared = takes.subscribe(key)
        subscribed()
        return shared
      },
    },
  })(request(requestBody), res)
  await ready
  gate.resolve({ sampleRate: 44100, data: Buffer.alloc(0), timings: null })
  await done
  leader.release()
  assert.equal(res.statusCode, 204)
  assert.equal(res.body.length, 0)
})

test('a synchronous final update unsubscribes before the take value settles', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const gate = gated()
  let unsubscribes = 0
  let subscribed
  const ready = new Promise(resolve => { subscribed = resolve })
  const res = response()
  const done = settled(res)
  createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes: {
      subscribe: () => {
        subscribed()
        return {
          value: gate.promise,
          onProgress: listener => {
            // A replayed or synchronous final update completes the take inside the call.
            listener({ ...TIMINGS, complete: true })
            return () => { unsubscribes += 1 }
          },
          release: () => {},
        }
      },
    },
  })(request(requestBody), res)
  await ready
  await done
  assert.notEqual(take, null)
  assert.deepEqual(linesOf(res), [{ ...TIMINGS, complete: true }])
  assert.equal(unsubscribes, 1, 'the listener is stopped as soon as the final line is written')
  gate.resolve({ sampleRate: 44100, data: Buffer.alloc(0), timings: TIMINGS })
})

test('the final line stays last when progress arrives after the take completes', async t => {
  const dir = await bundle(t)
  const requestBody = { text: 'Привет мир' }
  const take = await takeKeyFor(resolveEngineConfig(settingsFor(dir)()), { text: requestBody.text })
  const gate = gated()
  let listener = null
  let unsubscribes = 0
  let subscribed
  const ready = new Promise(resolve => { subscribed = resolve })
  const res = response()
  const done = settled(res)
  const handler = createWordTimingsHandler(settingsFor(dir), {
    cache: { getTimings: async () => null },
    takes: {
      subscribe: () => {
        subscribed()
        return {
          value: gate.promise,
          onProgress: callback => {
            listener = callback
            return () => { unsubscribes += 1 }
          },
          release: () => {},
        }
      },
    },
  })
  handler(request(requestBody), res)
  await ready
  assert.notEqual(take, null)
  const partial = { text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false }
  const firstLine = nextWrite(res)
  listener(partial)
  await firstLine
  gate.resolve({ sampleRate: 44100, data: Buffer.alloc(0), timings: TIMINGS })
  await done
  assert.deepEqual(linesOf(res), [partial, { ...TIMINGS, complete: true }])
  assert.equal(unsubscribes, 1, 'progress stops before the final line is written')
  listener({ text: TIMINGS.text, words: [TIMINGS.words[0]], complete: false })
  assert.deepEqual(linesOf(res), [partial, { ...TIMINGS, complete: true }], 'no line follows the final one')
})
