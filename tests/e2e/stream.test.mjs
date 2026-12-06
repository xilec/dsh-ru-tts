/**
 * Role end-to-end of the streaming route: a real HTTP server runs the plugin's
 * Web handler, a stub sidecar speaks the real JSON-lines protocol and emits
 * raw PCM16 frames. No model bundle, ffmpeg or browser is involved.
 */
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { apply } from '../../lib/node/index.js'

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'stream-service.mjs')
const FRAME_BYTES = 44100 / 5 * 2
const FRAMES = 4

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  throw new Error('the expected sidecar event never arrived')
}

test('stream route over HTTP: headers, live frames, abort and failure', async (t) => {
  const previousCwd = process.cwd()
  const home = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-stream-'))
  process.env.DSH_HOME = home
  const traceFile = join(home, 'trace.log')
  process.env.STUB_TRACE = traceFile
  const readTrace = () => {
    try {
      return readFileSync(traceFile, 'utf8')
    } catch {
      return ''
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
    servicePath: FIXTURE,
    bundlePath: join(home, 'bundle'),
    onnxRuntimePath: '',
    voice: '',
    modelVoiceMap: '',
    dictionary: '',
    codeBlockMode: 'brief',
    englishReading: 'auto',
    tableMode: 'full',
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
  const base = `http://127.0.0.1:${server.address().port}/api/ru-tts/stream`

  const post = (payload, signal) => fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal }),
  })

  try {
    await t.test('admission mirrors synthesize', async () => {
      const method = await fetch(base, { method: 'GET' })
      assert.equal(method.status, 405)
      const oversized = await post(`"${'x'.repeat(1024 * 1024 + 1)}"`)
      assert.equal(oversized.status, 400)
      const array = await post('[]')
      assert.equal(array.status, 400)
      const blank = await post({ text: '  ' })
      assert.equal(blank.status, 400)
      assert.equal((await blank.json()).error.code, 'bad-request')
    })

    await t.test('frames flow before the engine is done', async () => {
      const response = await post({ text: 'stream-ok' })
      assert.equal(response.status, 200)
      assert.match(response.headers.get('content-type') ?? '', /^audio\/l16;rate=44100;channels=1$/)
      assert.equal(response.headers.get('x-sample-rate'), '44100')
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.ok(response.body !== null)

      const reader = response.body.getReader()
      const first = await reader.read()
      assert.equal(first.done, false)
      assert.ok(first.value.byteLength > 0)
      assert.ok(!readTrace().includes('done'), 'the first bytes arrived only after the terminal frame')

      const chunks = [Buffer.from(first.value)]
      for (;;) {
        const next = await reader.read()
        if (next.done) break
        chunks.push(Buffer.from(next.value))
      }
      const bytes = Buffer.concat(chunks)
      assert.equal(bytes.length, FRAMES * FRAME_BYTES)
      assert.equal(bytes.length % 2, 0)
      await waitFor(() => readTrace().includes('done'))
      // The frames carry a deterministic per-frame pattern; order is stable.
      for (let seq = 0; seq < FRAMES; seq += 1) {
        assert.equal(bytes.readInt16LE(seq * FRAME_BYTES), (seq + 1) * 100 - 4000)
      }
    })

    await t.test('a disconnect cancels the sidecar and leaves no audio', async () => {
      const controller = new AbortController()
      const response = await post({ text: 'stream-hang' }, controller.signal)
      assert.equal(response.status, 200)
      const reader = response.body.getReader()
      const first = await reader.read()
      assert.equal(first.done, false)
      controller.abort()
      await assert.rejects(reader.read())
      await waitFor(() => readTrace().includes('cancel '))

      // The engine returned to idle: the next take still answers with audio.
      const next = await post({ text: 'stream-ok' })
      assert.equal(next.status, 200)
      await next.arrayBuffer()
    })

    await t.test('failures map before the first frame and truncate afterwards', async () => {
      const before = await post({ text: 'config-fail' })
      assert.equal(before.status, 503)
      assert.equal((await before.json()).error.code, 'bundle-missing')

      const engine = await post({ text: 'before-fail' })
      assert.equal(engine.status, 502)
      assert.equal((await engine.json()).error.code, 'engine-failed')

      const response = await post({ text: 'stream-fail' })
      assert.equal(response.status, 200)
      const reader = response.body.getReader()
      const first = await reader.read()
      assert.equal(first.done, false)
      let received = first.value.byteLength
      await assert.rejects(async () => {
        for (;;) {
          const next = await reader.read()
          if (next.done) break
          received += next.value.byteLength
        }
      })
      assert.ok(received < FRAMES * FRAME_BYTES, 'a failed stream was presented as complete')
      await waitFor(() => readTrace().includes('failed'))
    })

    await t.test('no audio file was persisted', () => {
      const files = readdirSync(home, { recursive: true })
        .filter(entry => typeof entry === 'string' && entry.endsWith('.wav'))
      assert.deepEqual(files, [])
    })
  } finally {
    await new Promise(resolve => { server.close(resolve) })
    for (const dispose of disposers) dispose()
    process.chdir(previousCwd)
  }
})
