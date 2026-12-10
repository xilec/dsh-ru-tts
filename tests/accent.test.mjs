/**
 * Accent component: manifest validation against the real releases, variant
 * selection, placement, and a full download against a local HTTP fixture.
 *
 * The fixture server serves the manifest shape the `ruaccent-nn-v1` release
 * publishes and a couple of tiny files standing in for the model payload; no
 * test touches the network.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { BundleDownloader } from '../lib/node/bundle-downloader.js'
import { DownloadError, STAGING_SUFFIX } from '../lib/node/download.js'
import {
  accentPaths, accentRoot, installedAccent, parseAccentManifest, resolveAccentSource, selectAccentVariant,
} from '../lib/node/accent.js'

const ROOT = join(process.cwd(), 'tmp')
const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'manifests')

async function scratch(name) {
  await mkdir(ROOT, { recursive: true })
  return await mkdtemp(join(ROOT, `accent-${name}-`))
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Build the manifest shape the accent release publishes.
 * @param files - asset name to bytes.
 * @param variant - variant id the files belong to.
 * @returns the manifest document.
 */
function accentManifest(files, variant) {
  const entries = [...files].map(([asset, bytes]) => ({
    path: asset.replace(`${variant}__`, '').replaceAll('__', '/'),
    asset,
    size: bytes.length,
    sha256: sha256(bytes),
  }))
  return {
    format_version: 1,
    component: 'ruaccent-nn',
    variants: [{ id: variant, size: entries.reduce((total, file) => total + file.size, 0), files: entries }],
  }
}

/**
 * Start a fixture release server.
 * @param options - manifest, files, an optional corrupt-asset set and a delay.
 * @returns the base URL and a stop function.
 */
async function fixture(options) {
  const files = new Map(Object.entries(options.files))
  const server = createServer(async (req, res) => {
    if (req.url === '/manifest.json') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(options.manifest))
      return
    }
    const asset = decodeURIComponent((req.url ?? '').slice(1))
    const bytes = files.get(asset)
    if (bytes === undefined) {
      res.writeHead(404)
      res.end()
      return
    }
    const body = options.corrupt?.has(asset) === true ? Buffer.alloc(bytes.length, 1) : bytes
    res.writeHead(200, { 'content-length': String(body.length) })
    if (options.delayMs === undefined) {
      res.end(body)
      return
    }
    for (let at = 0; at < body.length; at += 16) {
      if (res.destroyed) return
      res.write(body.subarray(at, at + 16))
      await sleep(options.delayMs)
    }
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    base: `http://127.0.0.1:${server.address().port}/`,
    stop: () => new Promise(resolve => server.close(resolve)),
  }
}

/**
 * Build a downloader pointed at one accent source.
 * @param destination - TeraTTS bundle directory (the accent root derives from it).
 * @param base - fixture base URL.
 * @param variant - configured accent variant.
 * @returns the downloader.
 */
function downloader(destination, base, variant = 'int8', onInstalled = undefined) {
  return new BundleDownloader({
    destination: () => destination,
    engine: () => 'teratts',
    source: () => base,
    accentSource: () => base,
    accentVariant: () => variant,
    onInstalled,
  })
}

/**
 * Poll until the downloader leaves the running state.
 * @param instance - downloader to read.
 * @returns the settled snapshot.
 */
async function settle(instance) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const snapshot = await instance.status()
    if (snapshot.state !== 'running') return snapshot
    await sleep(25)
  }
  throw new Error('accent download did not settle')
}

test('parseAccentManifest accepts the real ruaccent-nn-v1 manifest', async () => {
  const raw = JSON.parse(await readFile(join(FIXTURES, 'ruaccent-nn-v1.json'), 'utf8'))
  const parsed = parseAccentManifest(raw)
  assert.equal(parsed.component, 'ruaccent-nn')
  assert.deepEqual(parsed.variants.map(variant => variant.id), ['int8', 'fp32'])
  assert.equal(parsed.variants[0].size, 144_301_530)
  assert.equal(parsed.variants[1].size, 500_611_517)
  assert.equal(parsed.variants[0].files.length, 16)
  assert.equal(parsed.variants[1].files.length, 16)
})

test('parseAccentManifest refuses the TeraTTS bundle with a component hint', async () => {
  const raw = JSON.parse(await readFile(join(FIXTURES, 'teratts-models-v1.json'), 'utf8'))
  assert.throws(() => parseAccentManifest(raw), (error) => error instanceof DownloadError
    && error.code === 'bundle-component-mismatch'
    && /ruaccent-nn-v1/.test(error.message))
})

test('parseAccentManifest refuses a malformed variant list', () => {
  const good = { path: 'a.bin', asset: 'a.bin', size: 1, sha256: 'a'.repeat(64) }
  const manifest = variant => ({
    format_version: 1,
    component: 'ruaccent-nn',
    variants: [{ id: 'int8', size: 1, files: [good], ...variant }],
  })
  const cases = [
    { format_version: 2 },
    { component: 'teratts' },
    { variants: [] },
    manifest({ id: '../int8' }),
    manifest({ size: 2 }),
    manifest({ files: [] }),
  ]
  for (const raw of cases) {
    assert.throws(() => parseAccentManifest(raw), DownloadError)
  }
  assert.equal(parseAccentManifest(manifest({ id: 'int8' })).variants[0].id, 'int8')
})

test('selectAccentVariant defaults to int8 and refuses an unknown id', async () => {
  const raw = JSON.parse(await readFile(join(FIXTURES, 'ruaccent-nn-v1.json'), 'utf8'))
  const manifest = parseAccentManifest(raw)
  assert.equal(selectAccentVariant(manifest, '').id, 'int8')
  assert.equal(selectAccentVariant(manifest, 'fp32').id, 'fp32')
  assert.throws(() => selectAccentVariant(manifest, 'bf16'), (error) => error instanceof DownloadError
    && error.code === 'bundle-variant-invalid')
})

test('resolveAccentSource defaults to the accent release tag', () => {
  assert.equal(
    resolveAccentSource('').base.href,
    'https://github.com/xilec/RuVox/releases/download/ruaccent-nn-v1/',
  )
  assert.equal(resolveAccentSource('https://example.com/accent').base.href, 'https://example.com/accent/')
})

test('accentRoot places the component next to the TeraTTS bundle', () => {
  assert.equal(accentRoot('/data/ruvox/teratts'), '/data/ruvox/ruaccent-nn')
  assert.equal(accentRoot('/data/ruvox/teratts/'), '/data/ruvox/ruaccent-nn')
  assert.equal(accentRoot('teratts'), 'ruaccent-nn')
  assert.equal(accentPaths('/data/ruvox/teratts', 'int8').staging, '/data/ruvox/ruaccent-nn/int8.partial')
})

test('installs the int8 variant, records it and drops the staging copy', async () => {
  const tokenizer = Buffer.from('{"tokenizer":true}')
  const model = Buffer.from('onnx weights')
  const files = { 'int8__nn_omograph__tokenizer.json': tokenizer }
  const manifest = accentManifest(new Map([
    ['int8__nn_omograph__tokenizer.json', tokenizer],
    ['int8__nn_omograph__model.onnx', model],
  ]), 'int8')
  const server = await fixture({ files: { ...files, 'int8__nn_omograph__model.onnx': model }, manifest })
  const root = await scratch('install')
  try {
    const destination = join(root, 'teratts')
    const installed = []
    const instance = downloader(destination, server.base, 'int8', component => { installed.push(component) })
    const started = await instance.start({ component: 'accent' })
    assert.equal(started.state, 'running')
    assert.equal(started.component, 'accent')
    assert.equal(started.variant, 'int8')

    const settled = await settle(instance)
    assert.equal(settled.state, 'idle')
    assert.equal(settled.accent.present, true)
    assert.equal(settled.accent.valid, true)
    assert.equal(settled.accent.variant, 'int8')

    const variantDir = join(root, 'ruaccent-nn', 'int8')
    assert.equal((await readFile(join(variantDir, 'nn_omograph', 'tokenizer.json'))).toString(), tokenizer.toString())
    const record = JSON.parse(await readFile(join(root, 'ruaccent-nn', 'installed.json'), 'utf8'))
    assert.deepEqual(record, { variant: 'int8' })
    assert.deepEqual(installed, ['accent'])
    await assert.rejects(stat(join(root, 'ruaccent-nn', 'int8' + STAGING_SUFFIX)))
    await assert.rejects(stat(join(root, 'ruaccent-nn', 'fp32')))
  } finally {
    await server.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test('re-downloading an installed variant is a no-op', async () => {
  const tokenizer = Buffer.from('{"tokenizer":true}')
  const manifest = accentManifest(new Map([[ 'int8__nn_omograph__tokenizer.json', tokenizer ]]), 'int8')
  const server = await fixture({
    files: { 'int8__nn_omograph__tokenizer.json': tokenizer },
    manifest,
  })
  const root = await scratch('redownload')
  try {
    const instance = downloader(join(root, 'teratts'), server.base)
    await instance.start({ component: 'accent' })
    assert.equal((await settle(instance)).accent.variant, 'int8')

    const again = await instance.start({ component: 'accent' })
    assert.equal(again.state, 'idle')
    assert.equal(again.alreadyInstalled, true)
    assert.equal(again.accent.valid, true)
    assert.equal(again.accent.variant, 'int8')
    await assert.rejects(stat(join(root, 'ruaccent-nn', 'int8' + STAGING_SUFFIX)))
  } finally {
    await server.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test('refuses a second accent start while one is running', async () => {
  const bytes = Buffer.alloc(64 * 1024, 9)
  const manifest = accentManifest(new Map([['int8__big.bin', bytes]]), 'int8')
  const server = await fixture({ files: { 'int8__big.bin': bytes }, manifest, delayMs: 5 })
  const root = await scratch('busy')
  try {
    const instance = downloader(join(root, 'teratts'), server.base)
    const started = await instance.start({ component: 'accent' })
    assert.equal(started.state, 'running')
    await assert.rejects(
      instance.start({ component: 'accent' }),
      error => error instanceof DownloadError && error.code === 'bundle-busy',
    )
    await instance.cancel()
    const stopped = await settle(instance)
    assert.equal(stopped.state, 'idle')
    assert.equal(stopped.accent.valid, false)
  } finally {
    await server.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test('a failed fp32 replacement keeps the installed int8 variant', async () => {
  const tokenizer = Buffer.from('{"tokenizer":true}')
  const int8Manifest = accentManifest(new Map([['int8__nn_omograph__tokenizer.json', tokenizer]]), 'int8')
  const int8Server = await fixture({
    files: { 'int8__nn_omograph__tokenizer.json': tokenizer },
    manifest: int8Manifest,
  })
  const fp32Bytes = Buffer.from('fp32 tokenizer')
  const fp32Manifest = accentManifest(new Map([['fp32__nn_omograph__tokenizer.json', fp32Bytes]]), 'fp32')
  const fp32Server = await fixture({
    files: { 'fp32__nn_omograph__tokenizer.json': fp32Bytes },
    manifest: fp32Manifest,
    corrupt: new Set(['fp32__nn_omograph__tokenizer.json']),
  })
  const root = await scratch('replace')
  try {
    let base = int8Server.base
    const instance = new BundleDownloader({
      destination: () => join(root, 'teratts'),
      engine: () => 'teratts',
      source: () => base,
      accentSource: () => base,
      accentVariant: () => 'int8',
    })
    await instance.start({ component: 'accent' })
    assert.equal((await settle(instance)).accent.variant, 'int8')

    base = fp32Server.base
    const started = await instance.start({ component: 'accent', variant: 'fp32' })
    assert.equal(started.variant, 'fp32')
    const failed = await settle(instance)
    assert.equal(failed.state, 'failed')
    assert.equal(failed.error.code, 'bundle-integrity-failed')
    assert.equal(failed.accent.valid, true)
    assert.equal(failed.accent.variant, 'int8')
    assert.equal(
      (await readFile(join(root, 'ruaccent-nn', 'int8', 'nn_omograph', 'tokenizer.json'))).toString(),
      tokenizer.toString(),
    )
    await assert.rejects(stat(join(root, 'ruaccent-nn', 'fp32')))
  } finally {
    await int8Server.stop()
    await fp32Server.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test('installedAccent probes the variant directory without installed.json', async () => {
  const root = await scratch('probe')
  try {
    assert.deepEqual(await installedAccent(join(root, 'ruaccent-nn')), {
      present: false,
      valid: false,
      path: join(root, 'ruaccent-nn'),
    })
    await mkdir(join(root, 'ruaccent-nn', 'int8', 'nn_omograph'), { recursive: true })
    await writeFile(join(root, 'ruaccent-nn', 'int8', 'nn_omograph', 'tokenizer.json'), '{}')
    const probe = await installedAccent(join(root, 'ruaccent-nn'))
    assert.equal(probe.present, true)
    assert.equal(probe.valid, true)
    assert.equal(probe.variant, 'int8')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an installed TeraTTSv2 bundle is not downloaded again', async () => {
  const root = await scratch('installed-bundle')
  try {
    const destination = join(root, 'teratts')
    await mkdir(destination, { recursive: true })
    await writeFile(
      join(destination, 'manifest.json'),
      await readFile(join(FIXTURES, 'teratts-models-v1.json'), 'utf8'),
    )
    // A source that cannot be reached: a no-op must return before any fetch.
    const installed = []
    const instance = new BundleDownloader({
      destination: () => destination,
      engine: () => 'teratts',
      source: () => 'https://example.invalid/',
      accentSource: () => '',
      accentVariant: () => '',
      onInstalled: component => { installed.push(component) },
    })
    const snapshot = await instance.start()
    assert.deepEqual(installed, [])
    assert.equal(snapshot.state, 'idle')
    assert.equal(snapshot.alreadyInstalled, true)
    assert.equal(snapshot.installed.valid, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
