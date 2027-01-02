/**
 * The browser-side timings parser: the Host answers newline-delimited JSON and
 * every line must reach the caller as it arrives.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { requestWordTimings } from '../lib/node/client/api.js'

const TIMINGS = {
  text: 'Привет мир',
  words: [
    { start: 0.1, end: 0.4, startChar: 0, endChar: 6 },
    { start: 0.4, end: 0.7, startChar: 7, endChar: 9 },
  ],
}

function streamOf(lines) {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(line))
      controller.close()
    },
  })
}

test('requestWordTimings delivers each NDJSON line as it arrives', async () => {
  const saved = globalThis.fetch
  const partial = { ...TIMINGS, words: [TIMINGS.words[0]], complete: false }
  const final = { ...TIMINGS, complete: true }
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    body: streamOf([
      `${JSON.stringify(partial)}\n`,
      'not json\n',
      `${JSON.stringify(final)}\n`,
    ]),
  })
  try {
    const updates = []
    const result = await requestWordTimings({ text: TIMINGS.text }, update => { updates.push(update) })
    assert.deepEqual(updates, [partial, TIMINGS])
    assert.deepEqual(result, TIMINGS)
  } finally {
    globalThis.fetch = saved
  }
})

test('requestWordTimings keeps the last update when the stream breaks', async () => {
  const saved = globalThis.fetch
  const partial = { ...TIMINGS, words: [TIMINGS.words[0]], complete: false }
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`${JSON.stringify(partial)}\n`))
      },
      pull(controller) {
        controller.error(new Error('connection reset'))
      },
    }),
  })
  try {
    const updates = []
    const result = await requestWordTimings({ text: TIMINGS.text }, update => { updates.push(update) })
    assert.deepEqual(updates, [partial])
    assert.deepEqual(result, partial)
  } finally {
    globalThis.fetch = saved
  }
})

test('requestWordTimings cancels the reader when the stream breaks', async () => {
  const saved = globalThis.fetch
  const partial = { ...TIMINGS, words: [TIMINGS.words[0]], complete: false }
  let canceled = 0
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    body: {
      getReader() {
        let sent = false
        return {
          async read() {
            if (!sent) {
              sent = true
              return { done: false, value: new TextEncoder().encode(`${JSON.stringify(partial)}\n`) }
            }
            throw new Error('connection reset')
          },
          async cancel() { canceled += 1 },
          releaseLock() {},
        }
      },
    },
  })
  try {
    const updates = []
    const result = await requestWordTimings({ text: TIMINGS.text }, update => { updates.push(update) })
    assert.deepEqual(updates, [partial])
    assert.deepEqual(result, partial)
    assert.equal(canceled, 1)
  } finally {
    globalThis.fetch = saved
  }
})

test('requestWordTimings keeps reading when a listener throws', async () => {
  const saved = globalThis.fetch
  const partial = { ...TIMINGS, words: [TIMINGS.words[0]], complete: false }
  const final = { ...TIMINGS, complete: true }
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    body: streamOf([`${JSON.stringify(partial)}\n`, `${JSON.stringify(final)}\n`]),
  })
  try {
    const delivered = []
    const result = await requestWordTimings({ text: TIMINGS.text }, update => {
      delivered.push(update)
      if (update.complete === false) throw new Error('listener failed')
    })
    assert.deepEqual(delivered, [partial, TIMINGS])
    assert.deepEqual(result, TIMINGS)
  } finally {
    globalThis.fetch = saved
  }
})

test('requestWordTimings maps 204 to null and a failed answer to an error', async () => {
  const saved = globalThis.fetch
  try {
    globalThis.fetch = async () => ({ ok: true, status: 204, body: null })
    assert.equal(await requestWordTimings({ text: 'Привет' }), null)
    globalThis.fetch = async () => ({
      ok: false, status: 400,
      json: async () => ({ error: { code: 'bad-request', message: 'bad' } }),
    })
    await assert.rejects(requestWordTimings({ text: 'Привет' }), /bad/)
  } finally {
    globalThis.fetch = saved
  }
})
