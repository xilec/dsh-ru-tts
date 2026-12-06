/**
 * Profile-level audio-cache end-to-end: a real HTTP server runs the plugin
 * handlers, a stub sidecar speaks the JSON-lines protocol and ffmpeg encodes
 * the stream. No engine, model bundle or browser is involved.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../../lib/node/index.js'

const ROOT = new URL('../../', import.meta.url).pathname
const FIXTURE = join(ROOT, 'tests', 'fixtures', 'stream-service.mjs')
const WEBM_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3])
const MANIFEST = JSON.stringify({
  model_id: 'stub-model',
  model_version: 'v1',
  upstream_revision: 'rev-1',
  sample_rate: 44100,
})

async function waitFor(predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  throw new Error('the expected sidecar or cache event never arrived')
}

test('audio cache over HTTP: hit, concurrent join, clear and no stray audio directories', async (t) => {
  const previousCwd = process.cwd()
  const home = mkdtempSync(join(ROOT, 'tmp', 'cache-e2e-'))
  process.env.DSH_HOME = home
  const traceFile = join(home, 'trace.log')
  process.env.STUB_TRACE = traceFile
  const bundleDir = join(home, 'bundle')
  mkdirSync(bundleDir)
  writeFileSync(join(bundleDir, 'manifest.json'), MANIFEST)
  process.chdir(home)

  const readTrace = () => {
    try { return readFileSync(traceFile, 'utf8') } catch { return '' }
  }
  const syntheses = () => readTrace().split('\n').filter(line => line.startsWith('synthesize ')).length

  const routes = new Map()
  const disposers = []
  const child = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    settings: { configure() {} },
    webServer: {
      register(route) {
        routes.set(route.path, route.handler)
        return () => { routes.delete(route.path) }
      },
    },
  }
  const ctx = {
    fiber: {},
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    inject(_names, fn) { fn(child) },
  }
  const values = {
    servicePath: FIXTURE, bundlePath: bundleDir, onnxRuntimePath: '', voice: 'ru_m5',
    maxChars: 4000, timeoutMs: 5000, bundleUrl: '', accentUrl: '', accentVariant: '',
    codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'full',
    cacheMaxAgeDays: 30, cacheMaxBytes: 500 * 1024 * 1024,
  }
  const config = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { get: () => value }]),
  )
  apply(ctx, config)

  const server = createServer((req, res) => {
    const handler = routes.get(new URL(req.url ?? '/', 'http://localhost').pathname)
    if (handler === undefined) { res.statusCode = 404; res.end(); return }
    handler(req, res)
  })
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}/api/ru-tts`
  const post = (path, payload) => fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const status = async () => (await (await fetch(`${base}/status`)).json()).cache
  const bytesOf = async (response) => Buffer.concat(
    await Array.fromAsync(response.body, chunk => Buffer.from(chunk)),
  )

  try {
    await t.test('a miss synthesizes, encodes and stores a WebM take', async () => {
      const response = await post('/stream-opus', { text: 'cache-first' })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'audio/webm; codecs=opus')
      assert.equal(response.headers.get('x-sample-rate'), '44100')
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const bytes = await bytesOf(response)
      assert.equal(bytes.subarray(0, 4).compare(WEBM_MAGIC), 0)
      assert.ok(bytes.length > 4)
      assert.equal(syntheses(), 1)
      await waitFor(async () => (await status()).files === 1)
      const cache = await status()
      assert.equal(cache.bytes, bytes.length)
    })

    await t.test('a replay streams the cached bytes without calling the sidecar', async () => {
      const before = syntheses()
      const response = await post('/stream-opus', { text: 'cache-first' })
      assert.equal(response.status, 200)
      assert.deepEqual(await bytesOf(response), await bytesOf(await post('/stream-opus', { text: 'cache-first' })))
      assert.equal(syntheses(), before, 'no new sidecar synthesis for a hit')
      assert.equal((await status()).files, 1)
    })

    await t.test('concurrent identical requests synthesize once', async () => {
      const before = syntheses()
      const [first, second] = await Promise.all([
        post('/stream-opus', { text: 'cache-shared' }),
        post('/stream-opus', { text: 'cache-shared' }),
      ])
      assert.equal(first.status, 200)
      assert.equal(second.status, 200)
      const a = await bytesOf(first)
      const b = await bytesOf(second)
      assert.deepEqual(a, b)
      assert.equal(a.subarray(0, 4).compare(WEBM_MAGIC), 0)
      assert.equal(syntheses(), before + 1, 'only one synthesis served both clients')
      await waitFor(async () => (await status()).files === 2)
    })

    await t.test('clear removes only cached takes and refreshes status', async () => {
      const before = await status()
      assert.ok(before.files >= 2)
      const clear = await fetch(`${base}/cache/clear`, { method: 'POST' })
      assert.equal(clear.status, 200)
      assert.equal(clear.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await clear.json(), { files: before.files, bytes: before.bytes })
      assert.deepEqual(await status(), { files: 0, bytes: 0 })
      assert.equal((await fetch(`${base}/cache/clear`)).status, 405)
    })

    await t.test('the profile holds no audio files outside the cache directory', () => {
      const dirs = readdirSync(home, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort()
      assert.deepEqual(dirs, ['bundle', 'ru-tts-audio-cache'])
      const audio = readdirSync(home, { recursive: true })
        .filter(entry => typeof entry === 'string' && /\.(wav|webm|opus)$/.test(entry))
      assert.deepEqual(audio, [])
    })
  } finally {
    await new Promise(resolve => { server.close(resolve) })
    for (const dispose of disposers) dispose()
    process.chdir(previousCwd)
    rmSync(home, { recursive: true, force: true })
  }
})
