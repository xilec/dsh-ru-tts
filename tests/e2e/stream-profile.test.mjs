/**
 * Streaming end-to-end: the Host forwards PCM16 frames while the real engine
 * works, the browser receives audio before the synthesis completes, and the
 * request can be cancelled mid-stream. Skipped unless the engine is
 * installed.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ENGINE_SKIP, Harness, WEB_BUNDLES, expectedSampleRate, hasEngine } from './harness.mjs'

/** Long enough that the transfer cannot finish in one frame. */
const LONG_TEXT = [
  'Проверка потоковой озвучки.',
  'Первое предложение проверяет, что звук приходит раньше, чем движок закончил работу.',
  'Второе предложение добавляет длительности, чтобы начало воспроизведения было заметно на фоне общего времени.',
  'Третье предложение завершает проверку и добавляет длительности.',
].join(' ')

/** The same four sentences three times: the model load stops dominating the timing. */
const STREAM_TEXT = `${LONG_TEXT} ${LONG_TEXT} ${LONG_TEXT}`

describe('streaming end-to-end', { concurrency: false, skip: hasEngine() ? false : ENGINE_SKIP }, () => {
  it('forwards audio before the synthesis finishes', async () => {
    const harness = new Harness({ profile: 'stream', bundles: WEB_BUNDLES })
    const client = await harness.web()
    try {
      // The first request pays the one-off model load; warm the sessions so
      // the timing below measures streaming, not startup.
      const warmup = await client.request('/api/ru-tts/stream', {
        method: 'POST',
        body: { text: 'Прогрев движка перед замером.' },
      })
      const warmupReader = warmup.body.getReader()
      for (;;) {
        const { done } = await warmupReader.read()
        if (done) break
      }

      const startedAt = Date.now()
      const response = await client.request('/api/ru-tts/stream', {
        method: 'POST',
        body: { text: STREAM_TEXT },
      })
      assert.equal(response.status, 200)
      assert.match(response.headers.get('content-type') ?? '', /^audio\/l16/)
      assert.equal(response.headers.get('x-sample-rate'), String(expectedSampleRate()))
      assert.ok(response.body !== null)

      const reader = response.body.getReader()
      let firstChunkAt = null
      let bytes = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (firstChunkAt === null && value !== undefined) firstChunkAt = Date.now()
        bytes += value?.length ?? 0
      }
      const finishedAt = Date.now()
      assert.ok(firstChunkAt !== null, 'the stream carried no audio')
      const total = finishedAt - startedAt
      const first = firstChunkAt - startedAt
      assert.ok(first < total, `first audio ${first}ms should precede the end ${total}ms`)
      // Frames are emitted per sentence: the opening must arrive well before
      // the last one instead of after the whole synthesis.
      assert.ok(first <= total * 0.8, `first audio ${first}ms of ${total}ms`)
      assert.equal(bytes % 2, 0, 'PCM16 frames are whole samples')
      assert.ok(bytes > expectedSampleRate() * 2 * 0.5, `expected audible audio, got ${bytes} bytes`)
    } finally {
      await client.stop()
      await harness.dispose()
    }
  })

  it('cancels the stream when the client aborts', async () => {
    const harness = new Harness({ profile: 'stream-abort', bundles: WEB_BUNDLES })
    const client = await harness.web()
    try {
      const controller = new AbortController()
      const response = await client.request('/api/ru-tts/stream', {
        method: 'POST',
        body: { text: STREAM_TEXT },
        signal: controller.signal,
      })
      assert.equal(response.status, 200)
      const reader = response.body.getReader()
      const first = await reader.read()
      assert.equal(first.done, false)
      controller.abort()
      await assert.rejects(reader.read())

      // The next synthesis still answers: the engine was cancelled, not wedged.
      const status = await client.json('/api/ru-tts/status')
      assert.equal(status.status, 200)
    } finally {
      await client.stop()
      await harness.dispose()
    }
  })
})
