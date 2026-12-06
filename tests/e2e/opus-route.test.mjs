/**
 * Host end-to-end: the Opus route encodes the sidecar's PCM with ffmpeg.
 *
 * Uses the stub sidecar (no model) and the real ffmpeg: the route must answer
 * an appendable WebM stream and report a stable `encoder-missing` code before
 * writing any response headers when the sidecar has no encoder. Skipped when
 * ffmpeg is not on PATH.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { Harness, WEB_BUNDLES } from './harness.mjs'

const STUB = join(process.cwd(), 'tests', 'fixtures', 'stub-service.mjs')
const FFMPEG = process.env.DSH_RU_TTS_FFMPEG ?? 'ffmpeg'
const HAS_FFMPEG = spawnSync(FFMPEG, ['-version'], { stdio: 'ignore' }).status === 0
const SKIP = HAS_FFMPEG ? false : 'needs ffmpeg on PATH'

/** Drain a streamed response so the route can finish and cache its take. */
async function drain(response) {
  const reader = response.body.getReader()
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value?.length ?? 0
  }
  return bytes
}
/**
 * Point one Host process at the stub sidecar without touching process.env.
 * @param harness - the profile that will spawn the service.
 * @param ffmpeg - encoder path the stub should report; empty means none.
 * @returns environment overrides for `harness.serve`.
 */
function stubEnv(harness, ffmpeg = FFMPEG) {
  const wrapper = join(harness.root, 'stub-service')
  writeFileSync(wrapper, `#!/usr/bin/env node\nimport ${JSON.stringify(STUB)}\n`)
  chmodSync(wrapper, 0o755)
  return { DSH_RU_TTS_SERVICE: wrapper, STUB_FFMPEG: ffmpeg }
}

describe('Opus stream route', { concurrency: false, skip: SKIP }, () => {
  it('encodes the sidecar frames and serves WebM', async () => {
    const harness = new Harness({ profile: 'opus-route', bundles: WEB_BUNDLES })
    const server = await harness.serve({ env: stubEnv(harness) })
    await server.client.authenticate()
    const client = server.client
    try {
      const response = await client.request('/api/ru-tts/stream-opus', {
        method: 'POST',
        body: { text: 'Проверка маршрута Opus.' },
      })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'audio/webm; codecs=opus')
      assert.ok(response.body !== null)
      const reader = response.body.getReader()
      let bytes = 0
      let head = null
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (head === null && value !== undefined) head = Buffer.from(value)
        bytes += value?.length ?? 0
      }
      assert.ok(bytes > 0, 'the route carried no encoded audio')
      assert.equal(head?.subarray(0, 4).toString('hex'), '1a45dfa3', 'not an EBML/WebM header')

    } finally {
      await client.stop()
      await harness.dispose()
    }
  })

  it('answers encoder-missing before writing headers when ffmpeg is absent', async () => {
    const harness = new Harness({ profile: 'opus-route-missing', bundles: WEB_BUNDLES })
    const server = await harness.serve({ env: stubEnv(harness, '') })
    await server.client.authenticate()
    const client = server.client
    try {
      const response = await client.json('/api/ru-tts/stream-opus', {
        method: 'POST',
        body: { text: 'Без энкодера.' },
      })
      assert.equal(response.status, 503)
      assert.equal(response.body.error?.code, 'encoder-missing')
    } finally {
      await client.stop()
      await harness.dispose()
    }
  })

  it('replays a cached take without another synthesis', async () => {
    const harness = new Harness({ profile: 'opus-cache', bundles: WEB_BUNDLES })
    const bundle = join(harness.root, 'bundle')
    mkdirSync(bundle, { recursive: true })
    writeFileSync(join(bundle, 'manifest.json'), JSON.stringify({
      format_version: 1,
      model_id: 'stub-tts',
      model_version: 'test',
      upstream_revision: 'stub-revision',
      sample_rate: 44100,
      voices: [{ id: 'ru-default', language: 'ru' }],
    }))
    appendFileSync(join(harness.profileDir, 'cordis.patch.yml'), [
      '- id: ru-tts',
      '  config:',
      `    bundlePath: ${JSON.stringify(bundle)}`,
      '',
    ].join('\n'))
    const countFile = join(harness.root, 'synthesis-calls')
    writeFileSync(countFile, '')
    const wrapper = join(harness.root, 'stub-service-counted')
    writeFileSync(wrapper, `#!/usr/bin/env node\nimport ${JSON.stringify(STUB)}\n`)
    chmodSync(wrapper, 0o755)
    const server = await harness.serve({ env: { DSH_RU_TTS_SERVICE: wrapper, STUB_FFMPEG: FFMPEG, STUB_COUNT_FILE: countFile } })
    await server.client.authenticate()
    const client = server.client
    try {
      const first = await client.request('/api/ru-tts/stream-opus', {
        method: 'POST',
        body: { text: 'Кэш проверка.' },
      })
      assert.equal(first.status, 200)
      assert.ok(await drain(first) > 0)
      const calls = readFileSync(countFile, 'utf8').length
      assert.ok(calls > 0, 'the stub sidecar was never called')
      assert.equal(existsSync(join(harness.profileDir, 'ru-tts-recordings')), false, 'the removed history store was written')
      const status = await client.json('/api/ru-tts/status')
      assert.ok(status.body.cache.files >= 1, JSON.stringify(status.body.cache))

      const second = await client.request('/api/ru-tts/stream-opus', {
        method: 'POST',
        body: { text: 'Кэш проверка.' },
      })
      assert.equal(second.status, 200)
      assert.ok(await drain(second) > 0)
      assert.equal(readFileSync(countFile, 'utf8').length, calls, 'the sidecar was called for a cached take')
      const cached = await client.json('/api/ru-tts/status')
      assert.ok(cached.body.cache.files >= 1, JSON.stringify(cached.body.cache))

      const cleared = await client.json('/api/ru-tts/cache/clear', { method: 'POST' })
      assert.equal(cleared.status, 200)
      assert.ok(cleared.body.files >= 1)
      const after = await client.json('/api/ru-tts/status')
      assert.equal(after.body.cache.files, 0)
    } finally {
      await client.stop()
      await harness.dispose()
    }
  })

  it('joins identical synthesis requests that are in flight', async () => {
    const harness = new Harness({ profile: 'opus-join', bundles: WEB_BUNDLES })
    const bundle = join(harness.root, 'bundle')
    mkdirSync(bundle, { recursive: true })
    writeFileSync(join(bundle, 'manifest.json'), JSON.stringify({
      format_version: 1,
      model_id: 'stub-tts',
      model_version: 'test',
      upstream_revision: 'stub-revision',
      sample_rate: 44100,
      voices: [{ id: 'ru-default', language: 'ru' }],
    }))
    appendFileSync(join(harness.profileDir, 'cordis.patch.yml'), [
      '- id: ru-tts',
      '  config:',
      `    bundlePath: ${JSON.stringify(bundle)}`,
      '',
    ].join('\n'))
    const countFile = join(harness.root, 'synthesis-calls')
    writeFileSync(countFile, '')
    const wrapper = join(harness.root, 'stub-service-counted')
    writeFileSync(wrapper, `#!/usr/bin/env node\nimport ${JSON.stringify(STUB)}\n`)
    chmodSync(wrapper, 0o755)
    const server = await harness.serve({
      env: { DSH_RU_TTS_SERVICE: wrapper, STUB_FFMPEG: FFMPEG, STUB_SYNTHESIS_DELAY_MS: '400', STUB_COUNT_FILE: countFile },
    })
    await server.client.authenticate()
    const client = server.client
    try {
      const [first, second] = await Promise.all([
        client.request('/api/ru-tts/stream-opus', {
          method: 'POST',
          body: { text: 'Параллельный кэш.' },
        }),
        client.request('/api/ru-tts/stream-opus', {
          method: 'POST',
          body: { text: 'Параллельный кэш.' },
        }),
      ])
      assert.equal(first.status, 200)
      assert.equal(second.status, 200)
      assert.ok(await drain(first) > 0)
      assert.ok(await drain(second) > 0)
      assert.equal(readFileSync(countFile, 'utf8').length, 1, 'both requests started their own synthesis')
    } finally {
      await client.stop()
      await harness.dispose()
    }
  })

})
