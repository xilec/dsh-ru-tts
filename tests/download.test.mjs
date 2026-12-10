/**
 * Bundle downloader: manifest validation, source rules, planning, transfer
 * against a local HTTP fixture, promotion and the installed-bundle probe.
 *
 * No test touches the network: every transfer goes to a `node:http` server this
 * file starts on a loopback port.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  DEFAULT_BUNDLE_URL, DownloadError, defaultBundleUrl, freeBytes, installedBundle, MANIFEST_NAME,
  matchesFile, parseManifest, planDownload, promoteBundle, resolveSource, transferFile, STAGING_SUFFIX,
} from '../lib/node/download.js'

const ROOT = join(process.cwd(), 'tmp')
const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'manifests')

async function scratch(name) {
  await mkdir(ROOT, { recursive: true })
  return await mkdtemp(join(ROOT, `dl-${name}-`))
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function manifestFor(files, extra = {}) {
  return {
    format_version: 1,
    bundle_version: '1.0.0',
    model_id: 'terattsv2-distilled',
    voices: [{ id: 'ru_m5', language: 'ru' }],
    files,
    ...extra,
  }
}

test('parseManifest keeps a valid manifest and normalizes case', () => {
  const digest = 'A'.repeat(64)
  const parsed = parseManifest(manifestFor([{ path: 'models/a.onnx', asset: 'a.onnx', size: 4, sha256: digest }]))
  assert.equal(parsed.bundleVersion, '1.0.0')
  assert.equal(parsed.modelId, 'terattsv2-distilled')
  assert.deepEqual(parsed.voices, [{ id: 'ru_m5', language: 'ru' }])
  assert.equal(parsed.files[0].sha256, digest.toLowerCase())
})

test('parseManifest accepts a numeric bundle_version and normalizes it', () => {
  const parsed = parseManifest(manifestFor([
    { path: 'a.bin', asset: 'a.bin', size: 1, sha256: 'a'.repeat(64) },
  ], { bundle_version: 7 }))
  assert.equal(parsed.bundleVersion, '7')
})

test('parseManifest reads the real teratts-models-v1 manifest', async () => {
  const raw = JSON.parse(await readFile(join(FIXTURES, 'teratts-models-v1.json'), 'utf8'))
  const parsed = parseManifest(raw)
  assert.equal(parsed.bundleVersion, '1')
  assert.equal(parsed.voices.length, 10)
  assert.equal(parsed.files.length, 32)
})

test('parseManifest names another component instead of calling it invalid', async () => {
  const raw = JSON.parse(await readFile(join(FIXTURES, 'ruaccent-nn-v1.json'), 'utf8'))
  assert.throws(() => parseManifest(raw), (error) => error instanceof DownloadError
    && error.code === 'bundle-component-mismatch'
    && /teratts-models-v1/.test(error.message))
})

test('installedBundle keeps reading a string bundle_version', async () => {
  const root = await scratch('string-version')
  try {
    const destination = join(root, 'bundle')
    await mkdir(destination, { recursive: true })
    await writeFile(join(destination, MANIFEST_NAME), JSON.stringify(manifestFor([
      { path: 'a.bin', asset: 'a.bin', size: 1, sha256: 'a'.repeat(64) },
    ])))
    const probe = await installedBundle(destination)
    assert.equal(probe.valid, true)
    assert.equal(probe.bundleVersion, '1.0.0')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('parseManifest refuses unsafe entries', () => {
  const good = { path: 'a.bin', asset: 'a.bin', size: 1, sha256: 'a'.repeat(64) }
  const cases = [
    manifestFor([{ ...good, path: '../escape.bin' }]),
    manifestFor([{ ...good, path: '/absolute.bin' }]),
    manifestFor([{ ...good, asset: 'dir/a.bin' }]),
    manifestFor([{ ...good, sha256: 'nothex' }]),
    manifestFor([{ ...good, size: 0 }]),
    manifestFor([good, { ...good }]),
    manifestFor([], {}),
    manifestFor([good], { format_version: 2 }),
  ]
  for (const raw of cases) {
    assert.throws(() => parseManifest(raw), (error) => error instanceof DownloadError
      && error.code === 'bundle-manifest-invalid')
  }
  assert.throws(() => parseManifest({ format_version: 1 }), DownloadError)
})

test('the default source follows the selected engine', () => {
  assert.equal(defaultBundleUrl('teratts'), DEFAULT_BUNDLE_URL)
  assert.equal(defaultBundleUrl('gigaedge'),
    'https://github.com/xilec/RuVox/releases/download/gigaedge-models-v1')
  assert.equal(
    resolveSource('', defaultBundleUrl('gigaedge')).base.href,
    'https://github.com/xilec/RuVox/releases/download/gigaedge-models-v1/',
  )
})

test('resolveSource enforces the transport rules', () => {
  assert.equal(resolveSource('').base.href, 'https://github.com/xilec/RuVox/releases/download/teratts-models-v1/')
  assert.equal(resolveSource('https://example.com/assets').base.href, 'https://example.com/assets/')
  assert.equal(resolveSource('http://127.0.0.1:8080/b').base.href, 'http://127.0.0.1:8080/b/')
  for (const bad of ['http://example.com/b', 'ftp://example.com/b', 'https://u:p@example.com/b', 'https://example.com/b?x=1', 'nonsense']) {
    assert.throws(() => resolveSource(bad), (error) => error instanceof DownloadError
      && error.code === 'bundle-source-invalid')
  }
})

test('planDownload skips valid files, reuses staging and resumes a partial', async () => {
  const root = await scratch('plan')
  try {
    const destination = join(root, 'bundle')
    const staging = `${destination}${STAGING_SUFFIX}`
    await mkdir(join(staging, 'models'), { recursive: true })
    await mkdir(destination, { recursive: true })
    const a = Buffer.from('alpha')
    const b = Buffer.from('beta-file')
    const c = Buffer.from('gamma-partial')
    await writeFile(join(destination, 'a.bin'), a)
    await writeFile(join(staging, 'models', 'b.bin'), b)
    await writeFile(join(staging, 'models', 'c.bin.part'), c.subarray(0, 5))
    const manifest = parseManifest(manifestFor([
      { path: 'a.bin', asset: 'a.bin', size: a.length, sha256: sha256(a) },
      { path: 'models/b.bin', asset: 'b.bin', size: b.length, sha256: sha256(b) },
      { path: 'models/c.bin', asset: 'c.bin', size: c.length, sha256: sha256(c) },
      { path: 'models/d.bin', asset: 'd.bin', size: 3, sha256: 'b'.repeat(64) },
    ]))
    const plan = await planDownload(manifest, { destination, staging })
    assert.deepEqual(plan.skip.map(file => file.path), ['a.bin'])
    assert.deepEqual(plan.reuse.map(file => file.path), ['models/b.bin'])
    assert.deepEqual(plan.fetch.map(entry => [entry.file.path, entry.offset]), [['models/c.bin', 5], ['models/d.bin', 0]])
    assert.equal(plan.bytesToFetch, c.length - 5 + 3)
    assert.equal(await matchesFile(join(destination, 'a.bin'), manifest.files[0]), true)
    assert.equal(await matchesFile(join(destination, 'a.bin'), { ...manifest.files[0], sha256: 'c'.repeat(64) }), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('transferFile verifies bytes and resumes with a range request', async () => {
  const root = await scratch('transfer')
  const payload = Buffer.from('0123456789abcdef')
  const hits = []
  const server = createServer((req, res) => {
    hits.push({ url: req.url, range: req.headers.range ?? null })
    const raw = req.headers.range
    if (raw !== undefined && raw.startsWith('bytes=')) {
      const start = Number(raw.slice(6, -1))
      res.writeHead(206, { 'content-range': `bytes ${start}-${payload.length - 1}/${payload.length}` })
      res.end(payload.subarray(start))
      return
    }
    res.writeHead(200, { 'content-length': String(payload.length) })
    res.end(payload)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const dest = join(root, 'a.bin')
    await transferFile({
      url: new URL(`http://127.0.0.1:${port}/a.bin`),
      destination: dest,
      size: payload.length,
      sha256: sha256(payload),
      offset: 0,
    })
    assert.equal((await readFile(dest)).toString(), payload.toString())

    const resumed = join(root, 'b.bin')
    await writeFile(`${resumed}.part`, payload.subarray(0, 6))
    const deltas = []
    await transferFile({
      url: new URL(`http://127.0.0.1:${port}/a.bin`),
      destination: resumed,
      size: payload.length,
      sha256: sha256(payload),
      offset: 6,
      onProgress: ({ delta }) => deltas.push(delta),
    })
    assert.equal((await readFile(resumed)).toString(), payload.toString())
    assert.equal(hits.at(-1).range, 'bytes=6-')
    assert.equal(deltas.reduce((sum, value) => sum + value, 0), payload.length - 6)

    const ignored = join(root, 'c.bin')
    await writeFile(`${ignored}.part`, payload.subarray(0, 6))
    const plain = createServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(payload.length) })
      res.end(payload)
    })
    await new Promise(resolve => plain.listen(0, '127.0.0.1', resolve))
    try {
      await transferFile({
        url: new URL(`http://127.0.0.1:${plain.address().port}/a.bin`),
        destination: ignored,
        size: payload.length,
        sha256: sha256(payload),
        offset: 6,
      })
      assert.equal((await readFile(ignored)).toString(), payload.toString())
    } finally {
      await new Promise(resolve => plain.close(resolve))
    }
  } finally {
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  }
})

test('transferFile rejects a digest mismatch and removes the partial', async () => {
  const root = await scratch('mismatch')
  const payload = Buffer.from('payload')
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-length': String(payload.length) })
    res.end(payload)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const dest = join(root, 'a.bin')
    await assert.rejects(
      transferFile({
        url: new URL(`http://127.0.0.1:${server.address().port}/a.bin`),
        destination: dest,
        size: payload.length,
        sha256: 'a'.repeat(64),
        offset: 0,
      }),
      (error) => error instanceof DownloadError && error.code === 'bundle-integrity-failed',
    )
    await assert.rejects(stat(`${dest}.part`))
  } finally {
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  }
})

test('promoteBundle moves files and writes the manifest last', async () => {
  const root = await scratch('promote')
  try {
    const destination = join(root, 'bundle')
    const staging = `${destination}${STAGING_SUFFIX}`
    await mkdir(join(staging, 'models'), { recursive: true })
    const a = Buffer.from('alpha')
    await writeFile(join(staging, 'models', 'a.bin'), a)
    const raw = Buffer.from(JSON.stringify(manifestFor([
      { path: 'models/a.bin', asset: 'a.bin', size: a.length, sha256: sha256(a) },
    ])))
    await writeFile(join(staging, MANIFEST_NAME), raw)
    await promoteBundle({ manifest: parseManifest(JSON.parse(raw.toString())), manifestBytes: raw, staging, destination })
    assert.equal((await readFile(join(destination, 'models', 'a.bin'))).toString(), 'alpha')
    assert.deepEqual(await readFile(join(destination, MANIFEST_NAME)), raw)
    await assert.rejects(stat(staging))
    const installed = await installedBundle(destination)
    assert.equal(installed.present, true)
    assert.equal(installed.valid, true)
    assert.equal(installed.bundleVersion, '1.0.0')
    assert.deepEqual(installed.voices, ['ru_m5'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('installedBundle distinguishes absent, broken and valid bundles', async () => {
  const root = await scratch('probe')
  try {
    const missing = await installedBundle(join(root, 'none'))
    assert.deepEqual(missing, { present: false, valid: false, path: join(root, 'none') })
    const broken = join(root, 'broken')
    await mkdir(broken)
    await writeFile(join(broken, MANIFEST_NAME), '{not json')
    const probe = await installedBundle(broken)
    assert.equal(probe.present, true)
    assert.equal(probe.valid, false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('freeBytes reports a positive budget', async () => {
  const root = await scratch('disk')
  try {
    const free = await freeBytes(root)
    assert.equal(typeof free, 'number')
    assert.ok(free > 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
