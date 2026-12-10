/**
 * Hermetic end-to-end check of the model voice map: a real HTTP server runs the
 * plugin's Web handlers, a stub sidecar records the exact wire request, and two
 * model ids must produce different effective voice and reading modes on both
 * the WAV and PCM routes. No engine, bundle, decoder or browser is involved.
 */
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { apply } from '../../lib/node/index.js'

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'voice-map-service.mjs')
chmodSync(FIXTURE, 0o755)

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  throw new Error('the expected sidecar request never arrived')
}

test('two models produce different effective settings over HTTP', async (t) => {
  const previousCwd = process.cwd()
  const home = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-voice-map-'))
  process.env.DSH_HOME = home
  const traceFile = join(home, 'trace.log')
  process.env.STUB_TRACE = traceFile
  const requests = () => {
    try {
      return readFileSync(traceFile, 'utf8').split('\n').filter(line => line !== '').map(line => JSON.parse(line))
    } catch {
      return []
    }
  }
  process.chdir(home)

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
    engine: 'teratts',
    servicePath: FIXTURE,
    bundlePath: join(home, 'bundle'),
    onnxRuntimePath: '',
    voice: '',
    codeBlockMode: 'brief',
    englishReading: 'auto',
    tableMode: 'full',
    modelVoiceMap: JSON.stringify({
      default: { voice: 'ru_m5', codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'full' },
      models: {
        'model-b': { voice: 'ru_f1', codeBlockMode: 'full', englishReading: 'narrated', tableMode: 'announce' },
      },
    }),
    dictionary: JSON.stringify([{ from: 'GitHub', to: 'гитхаб' }]),
    maxChars: 4000,
    timeoutMs: 3000,
    bundleUrl: '',
    accentUrl: '',
    accentVariant: '',
  }
  const config = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { get: () => value }]),
  )
  apply(ctx, config)

  const server = createServer((req, res) => {
    const handler = routes.get(new URL(req.url ?? '/', 'http://localhost').pathname)
    if (handler === undefined) {
      res.statusCode = 404
      res.end()
      return
    }
    handler(req, res)
  })
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}/api/ru-tts`
  const post = (path, payload) => fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })

  try {
    await t.test('WAV synthesis resolves each model from its map entry', async () => {
      const known = await post('/synthesize', { text: 'GitHub', model: 'model-b' })
      assert.equal(known.status, 200)
      assert.match(Buffer.from(await known.arrayBuffer()).toString('ascii', 0, 4), /RIFF/)
      const fallback = await post('/synthesize', { text: 'GitHub', model: 'model-a' })
      assert.equal(fallback.status, 200)
      await waitFor(() => requests().length >= 2)

      const [mapped, unknown] = requests()
      assert.equal(mapped.voice, 'ru_f1')
      assert.equal(mapped.code_block_mode, 'read')
      assert.equal(mapped.english_reading, 'narrated')
      assert.equal(unknown.voice, 'ru_m5')
      assert.equal(unknown.code_block_mode, 'brief')
      assert.equal(unknown.english_reading, 'auto')
      for (const request of [mapped, unknown]) {
        assert.deepEqual(request.dictionary, [{ from: 'GitHub', to: 'гитхаб' }])
      }
    })

    await t.test('the streamed path applies the same per-model settings', async () => {
      const known = await post('/stream', { text: 'GitHub', model: 'model-b' })
      assert.equal(known.status, 200)
      for await (const _chunk of known.body) { /* drain the PCM body */ }
      const fallback = await post('/stream', { text: 'GitHub', model: 'model-a' })
      assert.equal(fallback.status, 200)
      for await (const _chunk of fallback.body) { /* drain the PCM body */ }
      await waitFor(() => requests().length >= 4)

      const mapped = requests()[2]
      const unknown = requests()[3]
      assert.equal(mapped.voice, 'ru_f1')
      assert.equal(mapped.code_block_mode, 'read')
      assert.equal(mapped.english_reading, 'narrated')
      assert.equal(unknown.voice, 'ru_m5')
      assert.equal(unknown.code_block_mode, 'brief')
      assert.equal(unknown.english_reading, 'auto')
    })

    await t.test('an explicit voice still wins over the model entry', async () => {
      const response = await post('/synthesize', { text: 'GitHub', model: 'model-b', voice: 'ru_override' })
      assert.equal(response.status, 200)
      await response.arrayBuffer()
      await waitFor(() => requests().length >= 5)
      assert.equal(requests()[4].voice, 'ru_override')
    })
  } finally {
    await new Promise(resolve => { server.close(resolve) })
    for (const dispose of disposers) dispose()
    process.chdir(previousCwd)
  }
})
