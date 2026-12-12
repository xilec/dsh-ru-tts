/**
 * Derived audio cache: key derivation, atomic storage, permissions, access
 * age, byte eviction and clearing. All state lives in a scratch directory.
 */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import {
  AudioCache, cacheKeyFor, fingerprintFor, isValidCacheKey, parseBundleIdentity,
} from '../lib/node/audio-cache.js'

const REPO_TMP = new URL('../tmp/', import.meta.url)
const DAY_MS = 86_400_000

/** A scratch directory inside the repo's ignored tmp/. */
async function scratch(t) {
  await mkdir(REPO_TMP, { recursive: true })
  const dir = await mkdtemp(join(REPO_TMP.pathname, 'audio-cache-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

/** One complete fingerprint; overrides keep sensitivity cases short. */
function fingerprint(overrides = {}) {
  return fingerprintFor({
    engine: 'gigaedge',
    voice: 'ru_m5',
    model: 'model-a',
    format: 'markdown',
    budget: 'reply',
    maxChars: '4000',
    codeBlockMode: 'brief',
    tableMode: 'full',
    englishReading: 'auto',
    dictionary: [{ from: 'GitHub', to: 'гитхаб' }],
    bundle: {
      modelId: 'terattsv2', modelVersion: 'v1', upstreamRevision: 'rev-7', sampleRate: 44100,
    },
    ...overrides,
  })
}

test('key is stable, canonical and never carries the raw text', () => {
  const text = 'Привет, мир! Секретный текст 42'
  const key = cacheKeyFor(text, fingerprint())
  assert.match(key, /^[0-9a-f]{64}-[0-9a-f]{64}\.webm$/)
  assert.equal(isValidCacheKey(key), true)
  assert.equal(key, cacheKeyFor(text, fingerprint()))
  assert.equal(key.includes('Привет'), false)
  assert.equal(key.includes('Секретный'), false)

  const reordered = { ...fingerprint() }
  const flipped = Object.fromEntries(Object.entries(reordered).reverse())
  assert.equal(cacheKeyFor(text, flipped), key, 'field order cannot change the fingerprint')
  assert.notEqual(cacheKeyFor(`${text} `, fingerprint()), key)
})

test('voice, mode, dictionary and bundle identity each change the key', () => {
  const base = cacheKeyFor('same text', fingerprint())
  const changed = [
    fingerprint({ engine: 'teratts' }),
    fingerprint({ voice: 'ru_f1' }),
    fingerprint({ model: 'model-b' }),
    fingerprint({ format: 'text' }),
    fingerprint({ budget: 'document' }),
    fingerprint({ maxChars: '2000' }),
    fingerprint({ codeBlockMode: 'full' }),
    fingerprint({ tableMode: 'skip' }),
    fingerprint({ englishReading: 'narrated' }),
    fingerprint({ dictionary: [] }),
    fingerprint({ bundle: { modelId: 'terattsv2', modelVersion: 'v1', upstreamRevision: 'rev-8', sampleRate: 44100 } }),
  ]
  for (const value of changed) assert.notEqual(cacheKeyFor('same text', value), base)
})

test('manifest identity requires a model id and a valid sample rate', () => {
  const identity = parseBundleIdentity(JSON.stringify({
    model_id: 'terattsv2', model_version: 'v1', upstream_revision: 'rev-7', sample_rate: 44100,
  }))
  assert.deepEqual(identity, {
    modelId: 'terattsv2', modelVersion: 'v1', upstreamRevision: 'rev-7', sampleRate: 44100,
  })
  assert.equal(parseBundleIdentity('not json'), undefined)
  assert.equal(parseBundleIdentity(JSON.stringify({ model_id: '', sample_rate: 44100 })), undefined)
  assert.equal(parseBundleIdentity(JSON.stringify({ model_id: 'x', sample_rate: 0 })), undefined)
})

test('malformed names are rejected without reading or writing anything', async t => {
  const cache = new AudioCache(await scratch(t))
  const hash = 'a'.repeat(64)
  const bad = [
    '', '../escape', `${hash}.webm`, `${hash}-${'b'.repeat(63)}.webm`,
    `${hash.toUpperCase()}-${'b'.repeat(64)}.webm`,
    `${hash}-${'b'.repeat(64)}.wav`,
    `${hash}-${'b'.repeat(64)}.webm.tmp`,
  ]
  for (const key of bad) {
    assert.equal(isValidCacheKey(key), false, key)
    assert.equal(await cache.get(key), null)
    await cache.put(key, Uint8Array.from([1]))
    await cache.remove(key)
  }
  assert.deepEqual(await cache.stats(), { files: 0, bytes: 0 })
})

test('put commits one 0600 file in a 0700 directory and a hit advances atime', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const key = cacheKeyFor('roundtrip', fingerprint())
  await cache.put(key, Uint8Array.from([1, 2, 3, 4]))

  assert.equal((await stat(dir)).mode & 0o777, 0o700)
  assert.equal((await stat(join(dir, key))).mode & 0o777, 0o600)
  assert.deepEqual(await readdir(dir), [key], 'no temporary sibling survives')

  const old = new Date(Date.now() - 5 * DAY_MS)
  await utimes(join(dir, key), old, old)
  const before = await stat(join(dir, key))
  const bytes = await cache.get(key)
  assert.deepEqual(bytes, Buffer.from([1, 2, 3, 4]))
  bytes[0] = 99
  assert.equal((await cache.get(key))[0], 1, 'a hit copies the bytes')
  const after = await stat(join(dir, key))
  assert.ok(after.atimeMs > before.atimeMs + 4 * DAY_MS)
  assert.equal(after.mtimeMs, before.mtimeMs, 'mtime stays observable')
})

test('retention removes takes past their access age but keeps fresh ones', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const fresh = cacheKeyFor('fresh', fingerprint())
  const stale = cacheKeyFor('stale', fingerprint())
  await cache.put(fresh, Uint8Array.from([1]))
  await cache.put(stale, Uint8Array.from([2]))
  const old = new Date(Date.now() - 10 * DAY_MS)
  await utimes(join(dir, stale), old, old)

  await cache.applyRetention(Number.MAX_SAFE_INTEGER, 3)
  assert.equal(await cache.get(stale), null)
  assert.notEqual(await cache.get(fresh), null)
  assert.deepEqual(await cache.stats(), { files: 1, bytes: 1 })
})

test('size eviction removes the least recently accessed takes down to 80%', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const now = Date.now()
  const keys = []
  for (let index = 0; index < 5; index += 1) {
    const key = cacheKeyFor(`size-${index}`, fingerprint())
    keys.push(key)
    await cache.put(key, new Uint8Array(100).fill(index + 1))
    const when = new Date(now - (5 - index) * 60_000)
    await utimes(join(dir, key), when, when)
  }
  assert.deepEqual(await cache.stats(), { files: 5, bytes: 500 })

  // 500 exceeds the 450 budget; the 80% target is 360, so two takes go.
  await cache.applyRetention(450, 30)
  assert.deepEqual(await cache.stats(), { files: 3, bytes: 300 })
  assert.equal(await cache.get(keys[0]), null)
  assert.equal(await cache.get(keys[1]), null)
  for (const key of keys.slice(2)) assert.notEqual(await cache.get(key), null)
})

test('clear deletes only valid cache files and is idempotent', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  await cache.put(cacheKeyFor('clear', fingerprint()), Uint8Array.from([1, 2, 3]))
  const note = join(dir, 'notes.txt')
  const wrongExtension = join(dir, `${'a'.repeat(64)}-${'b'.repeat(64)}.wav`)
  await writeFile(note, 'keep me')
  await writeFile(wrongExtension, 'keep me too')

  assert.deepEqual(await cache.clear(), { files: 1, bytes: 3 })
  assert.equal(await readFile(note, 'utf8'), 'keep me')
  assert.equal(await readFile(wrongExtension, 'utf8'), 'keep me too')
  assert.deepEqual(await cache.stats(), { files: 0, bytes: 0 })
  assert.deepEqual(await cache.clear(), { files: 0, bytes: 0 })
})

test('an absent directory is inert for every operation', async t => {
  const cache = new AudioCache(join(await scratch(t), 'never-created'))
  const key = cacheKeyFor('missing', fingerprint())
  assert.equal(await cache.get(key), null)
  assert.deepEqual(await cache.stats(), { files: 0, bytes: 0 })
  assert.deepEqual(await cache.clear(), { files: 0, bytes: 0 })
  await cache.remove(key)
  await cache.applyRetention(1, 1)
})


const TIMINGS = { text: 'Привет мир', words: [
  { start: 0.1, end: 0.4, startChar: 0, endChar: 6 },
  { start: 0.4, end: 0.7, startChar: 7, endChar: 9 },
] }

test('word timings are stored beside the take and removed with it', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const key = cacheKeyFor('timed', fingerprint())
  assert.equal(await cache.getTimings(key), null)
  await cache.put(key, Uint8Array.from([1, 2, 3]))
  await cache.putTimings(key, TIMINGS)
  assert.deepEqual(await cache.getTimings(key), TIMINGS)

  const names = await readdir(dir)
  assert.deepEqual(names.filter(name => name.endsWith('.words.json')), [key.replace(/\.webm$/, '.words.json')])
  assert.deepEqual(await cache.stats(), { files: 1, bytes: 3 + Buffer.byteLength(JSON.stringify(TIMINGS)) })

  await cache.remove(key)
  assert.equal(await cache.getTimings(key), null)
  assert.equal((await readdir(dir)).length, 0)
})

test('timings files are owner-only and reject every malformed key', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const key = cacheKeyFor('permissions', fingerprint())
  await cache.put(key, Uint8Array.from([1]))
  await cache.putTimings(key, TIMINGS)
  const info = await stat(join(dir, key.replace(/\.webm$/, '.words.json')))
  assert.equal(info.mode & 0o777, 0o600)

  await cache.putTimings('../escape', TIMINGS)
  assert.equal(await cache.getTimings('../escape'), null)
  assert.equal(await cache.getTimings('nope'), null)
})

test('retention and clear delete timings files and sweep orphans', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const fresh = cacheKeyFor('fresh', fingerprint())
  const old = cacheKeyFor('old', fingerprint())
  await cache.put(fresh, new Uint8Array(10))
  await cache.put(old, new Uint8Array(10))
  await cache.putTimings(fresh, TIMINGS)
  await cache.putTimings(old, TIMINGS)
  await utimes(join(dir, old), new Date(0), new Date(0))

  await cache.applyRetention(1024, 7)
  assert.equal(await cache.get(old), null)
  assert.equal(await cache.getTimings(old), null)
  assert.notEqual(await cache.getTimings(fresh), null)

  // A sidecar whose take vanished is swept instead of accumulating forever.
  const { unlink } = await import('node:fs/promises')
  await unlink(join(dir, fresh))
  await cache.applyRetention(1024, 7)
  assert.deepEqual((await readdir(dir)).filter(name => name.endsWith('.words.json')), [])

  await cache.put(old, new Uint8Array(4))
  await cache.putTimings(old, TIMINGS)
  assert.equal((await cache.clear()).files, 1)
  assert.deepEqual(await readdir(dir), [])
})

test('a corrupt timings file reads as absent without failing the take', async t => {
  const dir = await scratch(t)
  const cache = new AudioCache(dir)
  const key = cacheKeyFor('corrupt', fingerprint())
  await cache.put(key, Uint8Array.from([1]))
  await writeFile(join(dir, key.replace(/\.webm$/, '.words.json')), 'not json')
  assert.equal(await cache.getTimings(key), null)
  assert.deepEqual(await cache.stats(), { files: 1, bytes: 1 + Buffer.byteLength('not json') })
})
