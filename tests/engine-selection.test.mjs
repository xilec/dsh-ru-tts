/**
 * Engine selection: the GigaEdge default, per-engine bundle sources and data
 * directories, the downloader honouring the selected engine, the refusal to
 * install the TeraTTSv2-only accent on GigaEdge, and cache keys that never
 * cross engines. A local HTTP fixture stands in for the release; no test
 * touches the network.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { BundleDownloader } from '../lib/node/bundle-downloader.js'
import { cacheKeyFor, CACHE_SCHEMA_VERSION, fingerprintFor } from '../lib/node/audio-cache.js'
import { DownloadError, defaultBundleUrl, parseManifest } from '../lib/node/download.js'
import { getServiceClient, stopServiceClient } from '../lib/node/service.js'
import {
  DEFAULT_ENGINE, ENGINE_DEFAULT_VOICES, ENGINE_DIRS, ENGINE_IDS, ENGINE_RELEASES, normalizeEngine,
} from '../lib/node/settings.js'
import { resolveEngineConfig } from '../lib/node/tts.js'

const ROOT = join(process.cwd(), 'tmp')
const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'manifests')

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** A scratch directory inside the repo's ignored tmp/. */
async function scratch(t, name) {
  await mkdir(ROOT, { recursive: true })
  const dir = await mkdtemp(join(ROOT, `engine-${name}-`))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

/** Poll until the downloader leaves the running state. */
async function settle(instance) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const snapshot = await instance.status()
    if (snapshot.state !== 'running') return snapshot
    await sleep(25)
  }
  throw new Error('gigaedge download did not settle')
}

/**
 * Build the manifest shape the GigaEdge release publishes: no `component`
 * field, object voices with a speaker index and a 24 kHz sample rate.
 * @param files - asset name to bytes.
 * @returns the manifest document.
 */
function gigaedgeManifest(files) {
  return {
    format_version: 1,
    bundle_version: 1,
    model_id: 'tts.oss.1.0.0',
    sample_rate: 24_000,
    voices: [{ id: 'voice_1', speaker: 0 }, { id: 'voice_2', speaker: 1 }],
    files: [...files].map(([asset, bytes]) => ({
      path: asset, asset, size: bytes.length, sha256: sha256(bytes),
    })),
  }
}

/**
 * Start a fixture release server.
 * @param manifest - manifest document served at `/manifest.json`.
 * @param files - asset name to bytes.
 * @returns the base URL and a stop function.
 */
async function fixture(manifest, files) {
  const server = createServer((req, res) => {
    if (req.url === '/manifest.json') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(manifest))
      return
    }
    const bytes = files.get(decodeURIComponent((req.url ?? '').slice(1)))
    if (bytes === undefined) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'content-length': String(bytes.length) })
    res.end(bytes)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    base: `http://127.0.0.1:${server.address().port}/`,
    stop: () => new Promise(resolve => server.close(resolve)),
  }
}

test('GigaEdge is the default engine and each engine owns its release', () => {
  assert.equal(DEFAULT_ENGINE, 'gigaedge')
  assert.equal(normalizeEngine(undefined), 'gigaedge')
  assert.equal(normalizeEngine('teratts'), 'teratts')
  assert.equal(normalizeEngine('TeraTTS'), 'gigaedge')
  assert.equal(ENGINE_IDS.gigaedge, 'gigaedge-tts')
  assert.equal(ENGINE_IDS.teratts, 'terattsv2-distilled')
  assert.equal(ENGINE_DEFAULT_VOICES.gigaedge, 'voice_2')
  assert.equal(ENGINE_DEFAULT_VOICES.teratts, 'ru_m5')
  assert.equal(ENGINE_DIRS.gigaedge, 'gigaedge')
  assert.equal(ENGINE_DIRS.teratts, 'teratts')
  assert.equal(ENGINE_RELEASES.teratts, 'teratts-models-v1')
  assert.equal(defaultBundleUrl('gigaedge'), 'https://github.com/xilec/RuVox/releases/download/gigaedge-models-v1')
  assert.equal(defaultBundleUrl('teratts'), 'https://github.com/xilec/RuVox/releases/download/teratts-models-v1')
})

test('a manifest mismatch names the selected engine release', async () => {
  const accent = JSON.parse(await readFile(join(FIXTURES, 'ruaccent-nn-v1.json'), 'utf8'))
  assert.throws(
    () => parseManifest(accent, ENGINE_RELEASES.gigaedge),
    error => error instanceof DownloadError
      && error.code === 'bundle-component-mismatch'
      && /gigaedge-models-v1/.test(error.message),
  )
})

test('the downloader installs the GigaEdge bundle by default', async (t) => {
  const model = Buffer.from('gigaedge onnx weights')
  const files = new Map([['model.onnx', model]])
  const server = await fixture(gigaedgeManifest(files), files)
  t.after(() => server.stop())
  const root = await scratch(t, 'install')
  const destination = join(root, ENGINE_DIRS.gigaedge)
  const instance = new BundleDownloader({
    destination: () => destination,
    engine: () => 'gigaedge',
    source: () => server.base,
    accentSource: () => server.base,
    accentVariant: () => 'int8',
  })

  const started = await instance.start()
  assert.equal(started.component, 'gigaedge')
  const settled = await settle(instance)
  assert.equal(settled.state, 'idle')
  assert.equal(settled.installed.valid, true)
  assert.deepEqual(settled.installed.voices, ['voice_1', 'voice_2'])
  const installed = JSON.parse(await readFile(join(destination, 'manifest.json'), 'utf8'))
  assert.equal(installed.model_id, 'tts.oss.1.0.0')
  assert.equal(installed.sample_rate, 24_000)
})

test('a bundle installed for the other engine is not reported as installed', async (t) => {
  const root = await scratch(t, 'foreign')
  const destination = join(root, ENGINE_DIRS.gigaedge)
  await mkdir(destination, { recursive: true })
  await writeFile(
    join(destination, 'manifest.json'),
    await readFile(join(FIXTURES, 'teratts-models-v1.json')),
  )
  const instance = new BundleDownloader({
    destination: () => destination,
    engine: () => 'gigaedge',
    source: () => 'https://example.invalid/',
    accentSource: () => 'https://example.invalid/',
    accentVariant: () => 'int8',
  })

  const status = await instance.status()
  assert.equal(status.installed.present, true)
  assert.equal(status.installed.valid, false)
  assert.equal(status.installed.voices, undefined)
  await assert.rejects(
    () => instance.start({ component: 'gigaedge' }),
    error => error instanceof DownloadError
      && error.code === 'bundle-component-mismatch'
      && /another engine/.test(error.message)
      && /clear the bundle path/.test(error.message),
  )
})

test('the neural accentuation refuses to install for GigaEdge', async (t) => {
  const root = await scratch(t, 'accent-refused')
  const instance = new BundleDownloader({
    destination: () => join(root, ENGINE_DIRS.gigaedge),
    engine: () => 'gigaedge',
    source: () => 'https://example.invalid/',
    accentSource: () => 'https://example.invalid/',
    accentVariant: () => 'int8',
  })
  await assert.rejects(
    () => instance.start({ component: 'accent' }),
    error => error instanceof DownloadError
      && error.code === 'bundle-component-mismatch'
      && /teratts-models-v1/.test(error.message),
  )
  await assert.rejects(
    () => instance.start({ component: 'teratts' }),
    error => error instanceof DownloadError
      && error.code === 'bundle-component-mismatch'
      && /gigaedge-models-v1/.test(error.message),
  )
})

test('the shared sidecar client is keyed by engine', async () => {
  const options = { binary: '/bin/true', bundleDir: '/bundle', engine: 'gigaedge', timeoutMs: 1000 }
  try {
    const giga = getServiceClient(options)
    assert.equal(getServiceClient({ ...options }), giga, 'the same selection reuses the process')
    assert.notEqual(getServiceClient({ ...options, engine: 'teratts' }), giga)
  } finally {
    await stopServiceClient()
  }
})

test('an upgraded profile resolves to GigaEdge but keeps an explicit bundle path', () => {
  const legacy = resolveEngineConfig({ bundlePath: '/models/teratts-v2' })
  assert.equal(legacy.engine, 'gigaedge')
  assert.equal(legacy.bundlePath, '/models/teratts-v2')
  assert.equal(legacy.voice, 'voice_2')
})

test('cached takes never cross engines', () => {
  const input = {
    engine: 'gigaedge',
    voice: 'voice_2',
    model: '',
    format: 'markdown',
    budget: 'reply',
    maxChars: '4000',
    codeBlockMode: 'brief',
    tableMode: 'announce',
    englishReading: 'auto',
    dictionary: [],
    bundle: {
      modelId: 'tts.oss.1.0.0', modelVersion: '1', upstreamRevision: 'rev-1', sampleRate: 24_000,
    },
  }
  assert.equal(CACHE_SCHEMA_VERSION, 4)
  assert.notEqual(
    cacheKeyFor('one text', fingerprintFor(input)),
    cacheKeyFor('one text', fingerprintFor({ ...input, engine: 'teratts' })),
  )
})
