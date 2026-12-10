/**
 * Bundle download routes: install a fixture bundle through the Host, refuse a
 * concurrent start, cancel a transfer, and surface integrity and manifest
 * failures.
 *
 * The fixture is one loopback HTTP server serving a manifest and a few tiny
 * files, so the suite never reaches the network and the plugin config points at
 * it through `bundleUrl`.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { Harness, WEB_BUNDLES } from './harness.mjs'

const API = '/api/ru-tts/bundle'

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Start a fixture release server.
 * @param options - files to serve, per-chunk delay and whether to corrupt bytes.
 * @returns the base URL and a stop function.
 */
async function fixture(options) {
  const files = new Map(Object.entries(options.files))
  const manifest = {
    format_version: 1,
    bundle_version: '2.0.0',
    model_id: 'terattsv2-tiny',
    voices: [{ id: 'ru_m5', language: 'ru' }],
    files: [...files].map(([asset, bytes]) => ({
      path: `models/${asset}`,
      asset,
      size: bytes.length,
      sha256: sha256(bytes),
    })),
  }
  if (options.manifest !== undefined) {
    options.manifest.files ??= manifest.files
    Object.assign(manifest, options.manifest)
  }
  const server = createServer(async (req, res) => {
    if (req.url === '/manifest.json') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(manifest))
      return
    }
    const asset = decodeURIComponent((req.url ?? '').slice(1))
    const bytes = files.get(asset)
    if (bytes === undefined) {
      res.writeHead(404)
      res.end()
      return
    }
    const body = options.corrupt === true ? Buffer.alloc(bytes.length, 0) : bytes
    res.writeHead(200, { 'content-length': String(body.length) })
    if (options.delayMs === undefined) {
      res.end(body)
      return
    }
    const chunks = []
    for (let at = 0; at < body.length; at += 16) chunks.push(body.subarray(at, at + 16))
    for (const chunk of chunks) {
      if (res.destroyed) return
      res.write(chunk)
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
 * Point the plugin's settings at the fixture and a scratch destination.
 * @param harness - profile harness.
 * @param base - fixture base URL.
 * @param destination - bundle directory the test inspects.
 */
function configure(harness, base, destination, accentBase = undefined) {
  const rows = [
    "- id: ru-tts",
    "  config:",
    // The fixture bundle is a TeraTTSv2 bundle.
    `    engine: teratts`,
    `    bundlePath: ${JSON.stringify(destination)}`,
    `    bundleUrl: ${JSON.stringify(base)}`,
  ]
  if (accentBase !== undefined) rows.push(`    accentUrl: ${JSON.stringify(accentBase)}`)
  rows.push("")
  appendFileSync(join(harness.profileDir, "cordis.patch.yml"), rows.join("\n"))
}

async function waitFor(client, predicate, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const { status, body } = await client.json(API)
    assert.equal(status, 200)
    if (predicate(body)) return body
    if (Date.now() > deadline) throw new Error(`timeout waiting for bundle state, last ${JSON.stringify(body)}`)
    await sleep(150)
  }
}

test('installs a bundle through the route and reports it as installed', async () => {
  const files = { 'tiny.bin': Buffer.from('tiny payload'), 'style.bin': Buffer.from('style bytes') }
  const server = await fixture({ files })
  const harness = new Harness({ profile: 'bundle', bundles: WEB_BUNDLES })
  try {
    const destination = join(harness.root, 'bundle')
    configure(harness, server.base, destination)
    const client = await harness.web()
    const started = await client.json(API, { method: 'POST', body: {} })
    assert.equal(started.status, 202, JSON.stringify(started.body))
    assert.equal(started.body.state, 'running')

    const done = await waitFor(client, body => body.state !== 'running')
    assert.equal(done.state, 'idle')
    assert.equal(done.installed.present, true)
    assert.equal(done.installed.valid, true)
    assert.equal(done.installed.bundleVersion, '2.0.0')
    assert.deepEqual(done.installed.voices, ['ru_m5'])
    assert.equal(readFileSync(join(destination, 'models', 'tiny.bin'), 'utf8'), 'tiny payload')
    assert.equal(existsSync(`${destination}.partial`), false)

    const again = await client.json(API, { method: 'POST', body: {} })
    assert.equal(again.status, 202, JSON.stringify(again.body))
    const settled = await waitFor(client, body => body.state !== 'running')
    assert.equal(settled.installed.valid, true)

    const log = readFileSync(join(harness.profileDir, "ru-tts-logs", "service.log"), "utf8")
    assert.match(log, /\[download\] started download: teratts/)
    assert.match(log, /\[download\] finished download: teratts/)
  } finally {
    await harness.dispose()
    await server.stop()
  }
})

test('refuses a second start and cancels the running one', async () => {
  const files = { 'tiny.bin': Buffer.alloc(4096, 7) }
  const server = await fixture({ files, delayMs: 20 })
  const harness = new Harness({ profile: 'bundle-cancel', bundles: WEB_BUNDLES })
  try {
    configure(harness, server.base, join(harness.root, 'bundle'))
    const client = await harness.web()
    const first = await client.json(API, { method: 'POST', body: {} })
    assert.equal(first.status, 202)
    const second = await client.json(API, { method: 'POST', body: {} })
    assert.equal(second.status, 409)
    assert.equal(second.body.error.code, 'bundle-busy')

    const conflict = await client.request(API, { method: 'DELETE' })
    assert.equal(conflict.status, 204)
    const stopped = await waitFor(client, body => body.state !== 'running')
    assert.equal(stopped.state, 'idle')
    assert.equal(stopped.installed.present, false)
    const idleCancel = await client.request(API, { method: 'DELETE' })
    assert.equal(idleCancel.status, 409)
  } finally {
    await harness.dispose()
    await server.stop()
  }
})

test('reports an integrity failure when a file does not match its digest', async () => {
  const files = { 'tiny.bin': Buffer.from('expected bytes') }
  const server = await fixture({ files, corrupt: true })
  const harness = new Harness({ profile: 'bundle-integrity', bundles: WEB_BUNDLES })
  try {
    const destination = join(harness.root, 'bundle')
    configure(harness, server.base, destination)
    const client = await harness.web()
    const started = await client.json(API, { method: 'POST', body: {} })
    assert.equal(started.status, 202)
    const failed = await waitFor(client, body => body.state !== 'running')
    assert.equal(failed.state, 'failed')
    assert.equal(failed.error.code, 'bundle-integrity-failed')
    assert.equal(existsSync(destination), false)
  } finally {
    await harness.dispose()
    await server.stop()
  }
})

test('refuses a manifest whose path escapes the bundle', async () => {
  const files = { 'tiny.bin': Buffer.from('x') }
  const server = await fixture({ files, manifest: { files: [{ path: '../escape.bin', asset: 'tiny.bin', size: 1, sha256: 'a'.repeat(64) }] } })
  const harness = new Harness({ profile: 'bundle-traversal', bundles: WEB_BUNDLES })
  try {
    configure(harness, server.base, join(harness.root, 'bundle'))
    const client = await harness.web()
    const refused = await client.json(API, { method: 'POST', body: {} })
    assert.equal(refused.status, 400)
    assert.equal(refused.body.error.code, 'bundle-manifest-invalid')
  } finally {
    await harness.dispose()
    await server.stop()
  }
})

test('installs the accent component through the route', async () => {
  const tokenizer = Buffer.from('{"tokenizer":true}')
  const files = { 'int8__nn_omograph__tokenizer.json': tokenizer }
  const manifest = {
    format_version: 1,
    component: 'ruaccent-nn',
    variants: [{
      id: 'int8',
      size: tokenizer.length,
      files: [{
        path: 'nn_omograph/tokenizer.json',
        asset: 'int8__nn_omograph__tokenizer.json',
        size: tokenizer.length,
        sha256: sha256(tokenizer),
      }],
    }],
  }
  const server = await fixture({ files, manifest })
  const harness = new Harness({ profile: 'bundle-accent', bundles: WEB_BUNDLES })
  try {
    const destination = join(harness.root, 'bundle')
    configure(harness, 'http://127.0.0.1:9/', destination, server.base)
    const client = await harness.web()
    const unknown = await client.json(API, { method: 'POST', body: { component: 'accent', variant: 'bf16' } })
    assert.equal(unknown.status, 400)
    assert.equal(unknown.body.error.code, 'bundle-variant-invalid')

    const started = await client.json(API, { method: 'POST', body: { component: 'accent' } })
    assert.equal(started.status, 202, JSON.stringify(started.body))
    assert.equal(started.body.component, 'accent')
    const done = await waitFor(client, body => body.state !== 'running')
    assert.equal(done.state, 'idle')
    assert.equal(done.accent.present, true)
    assert.equal(done.accent.valid, true)
    assert.equal(done.accent.variant, 'int8')
    assert.equal(existsSync(join(harness.root, 'ruaccent-nn', 'int8', 'nn_omograph', 'tokenizer.json')), true)
    assert.deepEqual(
      JSON.parse(readFileSync(join(harness.root, 'ruaccent-nn', 'installed.json'), 'utf8')),
      { variant: 'int8' },
    )
  } finally {
    await harness.dispose()
    await server.stop()
  }
})

test('names the component when the accent route receives the TeraTTS manifest', async () => {
  const files = { 'tiny.bin': Buffer.from('x') }
  const server = await fixture({ files })
  const harness = new Harness({ profile: 'bundle-accent-mismatch', bundles: WEB_BUNDLES })
  try {
    configure(harness, 'http://127.0.0.1:9/', join(harness.root, 'bundle'), server.base)
    const client = await harness.web()
    const refused = await client.json(API, { method: 'POST', body: { component: 'accent' } })
    assert.equal(refused.status, 400)
    assert.equal(refused.body.error.code, 'bundle-component-mismatch')
    assert.match(refused.body.error.message, /ruaccent-nn-v1/)
  } finally {
    await harness.dispose()
    await server.stop()
  }
})
