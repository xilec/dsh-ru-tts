/**
 * Loopback release fixture shared by the bundle suites.
 *
 * One tiny manifest and a handful of files, so a download runs in milliseconds
 * and never reaches the network. The browser suite uses it to watch a real
 * download task settle; the bundle-route suite uses it for its transfer cases.
 * @module dsh-ru-tts/e2e/release-fixture
 */

import { createHash } from 'node:crypto'
import { createServer } from 'node:http'

/**
 * Digest one fixture file for the manifest.
 * @param bytes - file contents.
 * @returns the hex sha256.
 */
export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Pause between streamed chunks of a throttled fixture response. */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Start a fixture release server.
 * @param options - files to serve, per-chunk delay and whether to corrupt bytes.
 * @returns the base URL and a stop function.
 */
export async function fixtureRelease(options) {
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
