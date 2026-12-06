/**
 * End-to-end of the Opus route: a real HTTP server runs the plugin handlers,
 * a stub sidecar speaks the JSON-lines protocol, and ffmpeg from the dev shell
 * encodes the stream. No model bundle or browser is involved.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { apply } from '../../lib/node/index.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const FIXTURE = join(ROOT, 'tests', 'fixtures', 'stream-service.mjs')
const WEBM_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3])

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => { setTimeout(resolve, 20) })
  }
  throw new Error('the expected sidecar event never arrived')
}

function encoderPids() {
  try {
    // Only this test process's children count: sibling e2e files run their own
    // encoders with identical argument lines when suites run in parallel.
    return execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' })
      .split('\n')
      .filter((line) => {
        const [, ppid] = line.trim().split(/\s+/)
        return ppid === String(process.pid) && line.includes('libopus')
      })
  } catch {
    return []
  }
}

test('Opus route over HTTP: WebM header, progressive bytes, abort and cleanup', async (t) => {
  const previousCwd = process.cwd()
  const home = mkdtempSync(join(ROOT, 'tmp', 'opus-e2e-'))
  process.env.DSH_HOME = home
  const traceFile = join(home, 'trace.log')
  process.env.STUB_TRACE = traceFile
  const readTrace = () => {
    try { return readFileSync(traceFile, 'utf8') } catch { return '' }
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
    servicePath: FIXTURE, bundlePath: join(home, 'bundle'), onnxRuntimePath: '',
    voice: 'ru_m5', maxChars: 4000, timeoutMs: 5000, bundleUrl: '', accentUrl: '', accentVariant: '',
    codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'full',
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
  const base = `http://127.0.0.1:${server.address().port}/api/ru-tts/stream-opus`
  const post = (payload, signal) => fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal }),
  })
  const baseline = encoderPids()

  try {
    await t.test('admission mirrors the other routes', async () => {
      assert.equal((await fetch(base, { method: 'GET' })).status, 405)
      const bad = await post('[]')
      assert.equal(bad.status, 400)
      assert.equal((await bad.json()).error.code, 'bad-request')
    })

    await t.test('a WebM header and bytes arrive before the terminal frame', async () => {
      const response = await post({ text: 'stream-ok' })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'audio/webm; codecs=opus')
      assert.equal(response.headers.get('x-sample-rate'), '44100')
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.ok(response.body !== null)
      const reader = response.body.getReader()
      const first = await reader.read()
      assert.equal(first.done, false)
      assert.equal(Buffer.from(first.value).subarray(0, 4).compare(WEBM_MAGIC), 0)
      assert.ok(!readTrace().includes('done'), 'first bytes arrived only after the terminal frame')
      const chunks = [Buffer.from(first.value)]
      for (;;) {
        const next = await reader.read()
        if (next.done) break
        chunks.push(Buffer.from(next.value))
      }
      assert.ok(Buffer.concat(chunks).length > 4, 'only the header was streamed')
      await waitFor(() => readTrace().includes('done'))
      assert.deepEqual(encoderPids(), baseline, 'the encoder stayed alive after the response')
    })

    await t.test('aborting cancels both processes and leaves nothing behind', async () => {
      const controller = new AbortController()
      const response = await post({ text: 'stream-hang' }, controller.signal)
      assert.equal(response.status, 200)
      const reader = response.body.getReader()
      assert.equal((await reader.read()).done, false)
      controller.abort()
      await assert.rejects(reader.read())
      await waitFor(() => readTrace().includes('cancel '))
      await waitFor(() => encoderPids().length <= baseline.length, 5000)
    })

    await t.test('nothing was persisted', () => {
      const files = readdirSync(home, { recursive: true })
        .filter(entry => typeof entry === 'string' && /\.(wav|webm|opus)$/.test(entry))
      assert.deepEqual(files, [])
    })
  } finally {
    await new Promise(resolve => { server.close(resolve) })
    for (const dispose of disposers) dispose()
    process.chdir(previousCwd)
    rmSync(home, { recursive: true, force: true })
  }
})
