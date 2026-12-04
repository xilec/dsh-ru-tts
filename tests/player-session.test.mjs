import assert from 'node:assert/strict'
import test from 'node:test'
import { playSpeech, playerSnapshot, stopSpeech } from '../lib/node/client/player-session.js'

class FakeSink {
  constructor() {
    this.currentTime = 0
    this.destination = {}
    this.sources = []
    this.resumeCalls = 0
    this.closed = false
  }

  createBuffer(_channels, length, sampleRate) {
    return { length, duration: length / sampleRate, copyToChannel() {} }
  }

  createBufferSource() {
    const sink = this
    return {
      buffer: null,
      onended: null,
      connect() {},
      start(when) {
        sink.sources.push(when)
        setTimeout(() => this.onended?.(), 5)
      },
      stop() {},
    }
  }

  async resume() { this.resumeCalls += 1 }
  async suspend() {}
  async close() { this.closed = true }
}

class FakeAudioContext extends FakeSink {
  static instances = []

  constructor() {
    super()
    FakeAudioContext.instances.push(this)
  }
}

function streamResponse(rate = '8000') {
  let enqueue
  const chunks = new ReadableStream({
    start(controller) { enqueue = controller },
  })
  return {
    response: {
      ok: true,
      headers: { get: name => name === 'x-sample-rate' ? rate : null },
      body: chunks,
    },
    push(bytes) { enqueue.enqueue(bytes) },
    close() { enqueue.close() },
  }
}

function install(send) {
  const saved = { AudioContext: globalThis.AudioContext, fetch: globalThis.fetch }
  FakeAudioContext.instances.length = 0
  globalThis.AudioContext = FakeAudioContext
  globalThis.fetch = send
  return () => {
    globalThis.AudioContext = saved.AudioContext
    globalThis.fetch = saved.fetch
    stopSpeech()
  }
}

test('the audio context is created and unlocked before the response arrives', async () => {
  const stream = streamResponse()
  const restore = install(async () => stream.response)
  try {
    const running = playSpeech({
      takeId: 'a',
      request: { text: 'Привет' },
      fallback: async () => { throw new Error('the fallback must not run') },
    })
    // Everything before the first await runs in the click handler.
    assert.equal(FakeAudioContext.instances.length, 1)
    assert.equal(FakeAudioContext.instances[0].resumeCalls, 1)
    assert.equal(playerSnapshot().phase, 'connecting')
    stream.push(Uint8Array.from([0, 0, 0, 0]))
    stream.close()
    await running
    assert.equal(playerSnapshot().phase, 'ended')
    assert.equal(FakeAudioContext.instances[0].closed, true)
  } finally {
    restore()
  }
})

test('a new take aborts the old request and closes its context', async () => {
  const first = streamResponse()
  const second = streamResponse()
  let signal
  const restore = install(async (_url, init) => {
    signal ??= init.signal
    return FakeAudioContext.instances.length === 1 ? first.response : second.response
  })
  try {
    const oldTake = playSpeech({
      takeId: 'a',
      request: { text: 'first' },
      fallback: async () => { throw new Error('unused') },
    })
    assert.ok(signal instanceof AbortSignal)
    const newTake = playSpeech({
      takeId: 'b',
      request: { text: 'second' },
      fallback: async () => { throw new Error('unused') },
    })
    assert.equal(signal.aborted, true)
    assert.equal(playerSnapshot().takeId, 'b')
    await new Promise(resolve => { setImmediate(resolve) })
    assert.equal(FakeAudioContext.instances[0].closed, true)
    second.push(Uint8Array.from([0, 0, 0, 0]))
    second.close()
    await Promise.all([oldTake, newTake])
    assert.equal(playerSnapshot().takeId, 'b')
    assert.equal(playerSnapshot().phase, 'ended')
  } finally {
    restore()
  }
})

test('a stream that cannot be read falls back to the one-shot WAV route', async () => {
  const saved = {
    Audio: globalThis.Audio,
    createObjectURL: URL.createObjectURL,
    revokeObjectURL: URL.revokeObjectURL,
  }
  let played = false
  class FakeAudio {
    constructor(url) {
      assert.equal(url, 'blob:speech')
      this.onended = null
    }

    pause() {}
    removeAttribute() {}

    async play() {
      played = true
      setTimeout(() => this.onended?.(), 5)
    }
  }
  globalThis.Audio = FakeAudio
  URL.createObjectURL = () => 'blob:speech'
  URL.revokeObjectURL = () => undefined
  const restore = install(async () => { throw new TypeError('stream bodies are unavailable') })
  try {
    await playSpeech({
      takeId: 'a',
      request: { text: 'Привет' },
      fallback: async () => new Blob(['wav']),
    })
    await new Promise(resolve => { setTimeout(resolve, 20) })
    assert.equal(played, true)
    assert.equal(playerSnapshot().code, null)
    assert.equal(playerSnapshot().phase, 'ended')
  } finally {
    restore()
    globalThis.Audio = saved.Audio
    URL.createObjectURL = saved.createObjectURL
    URL.revokeObjectURL = saved.revokeObjectURL
  }
})
