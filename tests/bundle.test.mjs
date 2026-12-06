import assert from 'node:assert/strict'
import test from 'node:test'
import { DownloadError as BundleError, parseManifest, resolveSource } from '../lib/node/download.js'

const sha = 'a'.repeat(64)
const manifest = overrides => JSON.stringify({
  format_version: 1,
  bundle_version: 1,
  model_id: 'terattsv2-distilled',
  voices: [{ id: 'ru_m5' }],
  files: [{ path: 'models/a.onnx', asset: 'a.onnx', size: 12, sha256: sha }],
  ...overrides,
})

test('source validation accepts https and loopback http only', () => {
  assert.equal(resolveSource('https://example.com/release/').base.href, 'https://example.com/release/')
  assert.equal(resolveSource('http://127.0.0.1:8080/release').base.pathname, '/release/')
  assert.throws(
    () => resolveSource('http://example.org/assets'),
    error => error instanceof BundleError && error.code === 'bundle-source-invalid',
  )
  assert.throws(() => resolveSource('ftp://example.org'), /https|source/)
})

test('manifest validation normalizes the version and rejects unsafe entries', () => {
  const parsed = parseManifest(manifest())
  assert.equal(parsed.bundleVersion, '1')
  assert.deepEqual(parsed.files[0], { path: 'models/a.onnx', asset: 'a.onnx', size: 12, sha256: sha })
  const bad = [
    manifest({ files: [{ path: '../../etc/passwd', asset: 'a', size: 1, sha256: sha }] }),
    manifest({ files: [{ path: 'a', asset: 'a/b', size: 1, sha256: sha }] }),
    manifest({ files: [{ path: 'a', asset: 'a', size: 1, sha256: 'xyz' }] }),
    manifest({ format_version: 9 }),
    manifest({ files: [JSON.parse(manifest()).files[0], JSON.parse(manifest()).files[0]] }),
    manifest({ component: 'ruaccent-nn' }),
    manifest({ variants: [] }),
    '{not json',
  ]
  for (const text of bad) {
    assert.throws(() => parseManifest(text), error => error instanceof BundleError, text)
  }
  assert.throws(
    () => parseManifest(manifest({ component: 'ruaccent-nn' })),
    error => error.code === 'bundle-component-mismatch' && /teratts-models-v1/.test(error.message),
  )
})
