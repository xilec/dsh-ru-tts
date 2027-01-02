/**
 * Opus route cache seams with no real engine, encoder or disk store: a hit
 * bypasses the sidecar, a miss stores the completed take, and identical
 * in-flight requests share one synthesis.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { AudioCache, cacheKeyFor, fingerprintFor, parseBundleIdentity } from '../lib/node/audio-cache.js'
import { InFlightTakes } from '../lib/node/inflight-takes.js'
import { createOpusStreamHandler } from '../lib/node/opus-route.js'

const MANIFEST = JSON.stringify({
  model_id: 'stub-model', model_version: 'v1', upstream_revision: 'rev-1', sample_rate: 44100,
})
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])

/** A scratch bundle so the route can derive a cache key without a sidecar. */
async function bundle(t) {
  await mkdir(new URL('../tmp/', import.meta.url), { recursive: true })
  const dir = await mkdtemp(new URL('../tmp/opus-cache-bundle-', import.meta.url))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'manifest.json'), MANIFEST)
  return dir
}

/** In-memory stand-in for AudioCache. */
function store() {
  const files = new Map()
  const timings = new Map()
  let cleanups = 0
  return {
    files,
    timings,
    get cleanups() { return cleanups },
    async get(key) { return files.get(key) ?? null },
    async put(key, data) { files.set(key, Buffer.from(data)) },
    async getTimings(key) { return timings.get(key) ?? null },
    async putTimings(key, value) { timings.set(key, value) },
    async applyRetention() { cleanups += 1 },
  }
}

function request(body, method = 'POST') {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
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
  res.destroy = () => { res.destroyed = true; res.emit('close'); return res }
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

function encoder() {
  const stdout = new EventEmitter()
  stdout.pause = () => undefined
  stdout.resume = () => undefined
  return {
    stdout,
    writes: [],
    kills: 0,
    write(chunk) { this.writes.push(Buffer.from(chunk)); return true },
    end() { this.ended = true },
    kill() { this.kills += 1 },
    diagnostics: '',
    async waitForExit() { return 0 },
    emit(bytes) { stdout.emit('data', Buffer.from(bytes)) },
  }
}

function client(overrides = {}) {
  return {
    calls: 0,
    describe: async () => ({
      sampleRate: 44100, ffmpegPath: '/ffmpeg',
      voices: [{ id: 'ru_m5', language: 'ru' }],
    }),
    synthesizeStream: async (_request, consume) => {
      client.calls += 1
      return { durationSec: 0.1 }
    },
    ...overrides,
  }
}

/** Compute the key the route derives for one text from this bundle. */
function keyFor(dir, text) {
  const identity = parseBundleIdentity(MANIFEST)
  return cacheKeyFor(text, fingerprintFor({
    engine: 'gigaedge',
    voice: 'ru_m5',
    model: '',
    format: 'markdown',
    budget: 'reply',
    maxChars: '4000',
    codeBlockMode: 'brief',
    tableMode: 'announce',
    englishReading: 'auto',
    dictionary: [],
    bundle: identity,
  }))
}

async function run(handler, req, res) {
  const done = settled(res)
  handler(req, res)
  await done
  // The response ends before the best-effort store finishes.
  await new Promise(resolve => { setTimeout(resolve, 20) })
  return res
}

test('a cache hit streams the stored WebM without describing the service', async t => {
  const dir = await bundle(t)
  const cache = store()
  cache.files.set(keyFor(dir, 'cached text'), WEBM)
  const sidecar = client({ describe: async () => { throw new Error('sidecar must not be called') } })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache,
  })
  const res = await run(handler, request({ text: 'cached text' }), response())
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'audio/webm; codecs=opus')
  assert.equal(res.headers['x-sample-rate'], '44100')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.deepEqual(Buffer.concat(res.body), WEBM)
  assert.equal(cache.cleanups, 0, 'a hit runs no retention or write')
})

test('a miss stores the complete take and a later request hits it', async t => {
  const dir = await bundle(t)
  const cache = store()
  const active = encoder()
  let syntheses = 0
  const sidecar = client({
    synthesizeStream: async (_request, consume) => {
      syntheses += 1
      active.emit(WEBM)
      consume(Uint8Array.from([1, 2, 3]))
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active,
  })
  const first = await run(handler, request({ text: 'fresh text' }), response())
  assert.equal(first.statusCode, 200)
  assert.deepEqual(Buffer.concat(first.body), WEBM)
  assert.deepEqual(cache.files.get(keyFor(dir, 'fresh text')), WEBM)
  assert.equal(cache.cleanups, 2, 'retention runs before and after the write')

  const second = await run(handler, request({ text: 'fresh text' }), response())
  assert.deepEqual(Buffer.concat(second.body), WEBM)
  assert.equal(syntheses, 1)
})


test('a miss stores the take timings beside the audio and names the key', async t => {
  const dir = await bundle(t)
  const cache = store()
  const active = encoder()
  const words = [{ start: 0.05, end: 0.2, startChar: 0, endChar: 6 }]
  const sidecar = client({
    synthesizeStream: async (_request, consume) => {
      active.emit(WEBM)
      consume(Uint8Array.from([1, 2, 3]))
      return { durationSec: 0.1, words }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active,
  })
  const res = await run(handler, request({ text: 'Привет' }), response())
  const key = res.headers['x-ru-tts-take-key']
  assert.equal(key, keyFor(dir, 'Привет'))
  assert.deepEqual(await cache.getTimings(key), {
    text: 'Привет',
    words: [{ start: 0.05, end: 0.2, startChar: 0, endChar: 6 }],
  })
})

test('a take without timed words stores no timings file', async t => {
  const dir = await bundle(t)
  const cache = store()
  const active = encoder()
  const sidecar = client({
    synthesizeStream: async (_request, consume) => {
      active.emit(WEBM)
      consume(Uint8Array.from([1]))
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active,
  })
  const res = await run(handler, request({ text: 'без таймингов' }), response())
  assert.equal(res.headers['x-ru-tts-take-key'], keyFor(dir, 'без таймингов'))
  assert.equal(cache.timings.size, 0)
})

test('concurrent identical requests synthesize once and share the take', async t => {
  const dir = await bundle(t)
  const cache = store()
  const active = encoder()
  let release
  const gate = new Promise(resolve => { release = resolve })
  let syntheses = 0
  const sidecar = client({
    synthesizeStream: async () => {
      syntheses += 1
      await gate
      active.emit(WEBM)
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active,
  })
  const first = response()
  const second = response()
  const doneFirst = settled(first)
  const doneSecond = settled(second)
  handler(request({ text: 'shared text' }), first)
  handler(request({ text: 'shared text' }), second)
  await new Promise(resolve => { setTimeout(resolve, 20) })
  assert.equal(syntheses, 1)
  release()
  await doneFirst
  await doneSecond
  await new Promise(resolve => { setTimeout(resolve, 20) })
  assert.deepEqual(Buffer.concat(first.body), WEBM)
  assert.deepEqual(Buffer.concat(second.body), WEBM)
  assert.deepEqual(cache.files.get(keyFor(dir, 'shared text')), WEBM)
})

test('a failed synthesis stores nothing and a retry starts fresh', async t => {
  const dir = await bundle(t)
  const cache = store()
  let attempts = 0
  const sidecar = client({
    synthesizeStream: async () => {
      attempts += 1
      if (attempts === 1) throw new Error('engine went away')
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => encoder(),
  })
  const failed = await run(handler, request({ text: 'retry text' }), response())
  assert.equal(failed.statusCode, 502)
  assert.equal(JSON.parse(Buffer.concat(failed.body).toString('utf8')).error.code, 'engine-failed')
  assert.equal(cache.files.size, 0)

  const retry = await run(handler, request({ text: 'retry text' }), response())
  assert.equal(retry.statusCode, 200)
  assert.equal(attempts, 2)
  assert.deepEqual(cache.files.get(keyFor(dir, 'retry text')), Buffer.alloc(0))
})

test('an aborted request body never leaks an unhandled rejection', async () => {
  let unhandled = 0
  const onUnhandled = () => { unhandled += 1 }
  process.on('unhandledRejection', onUnhandled)
  try {
    const handler = createOpusStreamHandler(() => ({}))
    const res = response()
    const req = new Readable({ read() { this.destroy(new Error('client reset')) } })
    req.method = 'POST'
    handler(req, res)
    await new Promise(resolve => { setTimeout(resolve, 20) })
    assert.equal(unhandled, 0, 'the route handles its own rejections')
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('a client that left during lookup receives no cached bytes', async t => {
  const dir = await bundle(t)
  const cache = store()
  cache.files.set(keyFor(dir, 'left early'), WEBM)
  const sidecar = client({
    describe: async () => { throw new Error('sidecar must not be called') },
    synthesizeStream: async () => { throw new Error('sidecar must not be called') },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache,
  })
  const res = response()
  res.destroy()
  handler(request({ text: 'left early' }), res)
  await new Promise(resolve => { setTimeout(resolve, 20) })
  assert.deepEqual(res.body, [])
  assert.equal(res.statusCode, 0)
})

test('one subscriber leaving keeps the shared synthesis alive for the other', async t => {
  const dir = await bundle(t)
  const cache = store()
  const active = encoder()
  let release
  const gate = new Promise(resolve => { release = resolve })
  const sidecar = client({
    synthesizeStream: async () => {
      await gate
      active.emit(WEBM)
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active,
  })
  const leader = response()
  const follower = response()
  const doneFollower = settled(follower)
  handler(request({ text: 'one leaves' }), leader)
  handler(request({ text: 'one leaves' }), follower)
  await new Promise(resolve => { setTimeout(resolve, 20) })
  leader.destroy()
  release()
  await doneFollower
  await new Promise(resolve => { setTimeout(resolve, 20) })
  assert.deepEqual(Buffer.concat(follower.body), WEBM)
  assert.deepEqual(cache.files.get(keyFor(dir, 'one leaves')), WEBM)
})

test('a successful take that crosses the byte budget evicts immediately', async t => {
  const dir = await bundle(t)
  const cacheDir = await mkdtemp(new URL('../tmp/opus-cache-store-', import.meta.url))
  t.after(() => rm(cacheDir, { recursive: true, force: true }))
  const cache = new AudioCache(cacheDir)
  const active = encoder()
  const sidecar = client({
    synthesizeStream: async () => {
      active.emit(WEBM)
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active,
    limits: () => ({ maxBytes: 12, maxAgeDays: 30 }),
  })
  for (const text of ['one', 'two', 'three', 'four']) {
    await run(handler, request({ text }), response())
  }
  const stats = await cache.stats()
  assert.ok(stats.bytes <= 9, `usage ${String(stats.bytes)} exceeds 80% of the 12-byte budget`)
})

test('the encoded route publishes partial timings and a final update after storing', async t => {
  const dir = await bundle(t)
  const cache = store()
  const events = []
  const put = cache.put
  cache.put = async (key, data) => { events.push('put'); await put(key, data) }
  const putTimings = cache.putTimings
  cache.putTimings = async (key, value) => { events.push('putTimings'); await putTimings(key, value) }
  const takes = new InFlightTakes()
  const active = encoder()
  const updates = []
  let follower = null
  const text = `${'Первое предложение. '.repeat(6)}Второе предложение.`
  let calls = 0
  let reachedSecond
  const secondReached = new Promise(resolve => { reachedSecond = resolve })
  let releaseSecond
  const secondGate = new Promise(resolve => { releaseSecond = resolve })
  const sidecar = client({
    synthesizeStream: async (request, consume) => {
      calls += 1
      if (calls === 1) {
        follower = takes.subscribe(keyFor(dir, text))
        follower?.onProgress(update => {
          updates.push(update)
          if (update.complete === true) events.push('final')
        })
      } else {
        reachedSecond()
        await secondGate
      }
      active.emit(WEBM)
      consume(Uint8Array.from([1, 2, 3]))
      return {
        durationSec: 0.1,
        words: [{ start: 0.05, end: 0.1, startChar: 0, endChar: request.text.trimEnd().length }],
      }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active, takes,
  })
  const res = response()
  const done = settled(res)
  handler(request({ text }), res)
  await secondReached
  assert.equal(updates.length, 1, 'the first chunk published its partial update')
  assert.equal(updates[0].complete, false)
  assert.equal(updates[0].text, text)
  assert.equal(updates[0].words.length, 1)
  releaseSecond()
  await done
  assert.deepEqual(updates.map(update => update.complete), [false, false, true])
  assert.ok(updates.every(update => update.text === text))
  assert.ok(events.includes('put') && events.includes('putTimings'))
  assert.ok(events.indexOf('putTimings') < events.indexOf('final'), 'the final update follows the store write')
  follower?.release()
})

test('a failed encode publishes no complete timings update', async t => {
  const dir = await bundle(t)
  const cache = store()
  const active = encoder()
  active.waitForExit = async () => 1
  const takes = new InFlightTakes()
  const updates = []
  let follower = null
  const text = `${'Первое предложение. '.repeat(6)}Второе предложение.`
  const sidecar = client({
    synthesizeStream: async (request, consume) => {
      if (follower === null) {
        follower = takes.subscribe(keyFor(dir, text))
        follower?.onProgress(update => updates.push(update))
      }
      active.emit(WEBM)
      consume(Uint8Array.from([1, 2, 3]))
      return {
        durationSec: 0.1,
        words: [{ start: 0.05, end: 0.1, startChar: 0, endChar: request.text.trimEnd().length }],
      }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active, takes,
  })
  const res = response()
  const done = settled(res)
  handler(request({ text }), res)
  await done
  assert.equal(updates.length, 2, 'only the two partial chunk updates were published')
  assert.ok(updates.every(update => update.complete === false))
  assert.equal(cache.files.size, 0)
  assert.equal(cache.timings.size, 0)
  follower?.release()
})

test('a take without timed words still publishes its final empty update', async t => {
  const dir = await bundle(t)
  const cache = store()
  const takes = new InFlightTakes()
  const active = encoder()
  const updates = []
  let follower = null
  const sidecar = client({
    synthesizeStream: async () => {
      follower = takes.subscribe(keyFor(dir, 'без таймингов'))
      follower?.onProgress(update => updates.push(update))
      return { durationSec: 0.1 }
    },
  })
  const handler = createOpusStreamHandler(() => ({ bundlePath: dir, voice: 'ru_m5', maxChars: 4000 }), {
    client: sidecar, cache, encoderFactory: () => active, takes,
  })
  const res = response()
  const done = settled(res)
  handler(request({ text: 'без таймингов' }), res)
  await done
  assert.equal(res.statusCode, 200)
  assert.deepEqual(updates, [{ text: 'без таймингов', words: [], complete: true }])
  assert.equal(cache.timings.size, 0)
  follower?.release()
})
