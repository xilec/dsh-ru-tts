import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { clampSeek, estimateSpeechDuration, SpeechPlayer } from '../lib/node/client/speech-player.js'

class FakeAudio extends EventEmitter {
  constructor() {
    super()
    this.paused = true
    this.ended = false
    this.currentTime = 0
    this.duration = 12
    this.volume = 1
    this.muted = false
    this.defaultPlaybackRate = 1
    this.playbackRate = 1
    this.readyState = 4
    this._src = ''
    this.rangeEnd = 0
  }

  // A real element resets playbackRate when a source is attached; the player
  // must re-apply the requested rate after that.
  get src() { return this._src }
  set src(value) { this._src = value; if (value !== '') this.playbackRate = this.defaultPlaybackRate }

  addEventListener(type, listener) { this.on(type, listener) }
  removeEventListener(type, listener) { this.off(type, listener) }

  get buffered() {
    return { length: this.rangeEnd > 0 ? 1 : 0, end: () => this.rangeEnd }
  }

  async play() {
    this.paused = false
    this.emit('playing')
  }

  pause() {
    // The real element emits `pause` only on a playing element.
    if (this.paused) return
    this.paused = true
    this.emit('pause')
  }
  load() { this.emit('loadedmetadata') }

  removeAttribute() {}
}

class FakeSourceBuffer extends EventEmitter {
  addEventListener(type, listener) { this.on(type, listener) }
  removeEventListener(type, listener) { this.off(type, listener) }
  constructor(audio) {
    super()
    this.audio = audio
    this.updating = false
    this.appended = []
  }

  appendBuffer(bytes) {
    this.appended.push(Buffer.from(bytes))
    this.audio.rangeEnd = Math.max(this.audio.rangeEnd, this.appended.length * 3)
    queueMicrotask(() => this.emit('updateend'))
  }
}

class FakeMediaSource extends EventEmitter {
  addEventListener(type, listener) { this.on(type, listener) }
  removeEventListener(type, listener) { this.off(type, listener) }
  static supported = true

  static isTypeSupported() { return FakeMediaSource.supported }

  constructor(audio) {
    super()
    this.readyState = 'open'
    this.audio = audio
    this.ended = false
  }

  addSourceBuffer() {
    this.buffer = new FakeSourceBuffer(this.audio)
    return this.buffer
  }

  endOfStream() { this.ended = true }
}

function install(rate = '8000') {
  const saved = {
    Audio: globalThis.Audio, MediaSource: globalThis.MediaSource,
    HTMLMediaElement: globalThis.HTMLMediaElement, fetch: globalThis.fetch,
    createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL,
  }
  const audios = []
  const sources = []
  globalThis.Audio = class { constructor() { const audio = new FakeAudio(); audios.push(audio); return audio } }
  globalThis.MediaSource = class extends FakeMediaSource { constructor() { super(audios.at(-1)); sources.push(this) } }
  globalThis.HTMLMediaElement = { HAVE_FUTURE_DATA: 3 }
  URL.createObjectURL = () => 'blob:speech'
  URL.revokeObjectURL = () => undefined
  return {
    audios, sources,
    restore() {
      globalThis.Audio = saved.Audio
      globalThis.MediaSource = saved.MediaSource
      globalThis.HTMLMediaElement = saved.HTMLMediaElement
      globalThis.fetch = saved.fetch
      URL.createObjectURL = saved.createObjectURL
      URL.revokeObjectURL = saved.revokeObjectURL
    },
    stubFetch(chunks) {
      let enqueue
      const body = new ReadableStream({ start(controller) { enqueue = controller } })
      globalThis.fetch = async () => ({ ok: true, body, headers: { get: () => rate } })
      return { push: bytes => enqueue.enqueue(bytes), close: () => enqueue.close() }
    },
  }
}

test('seek targets are clamped to received audio or the final duration', () => {
  assert.equal(clampSeek(6, 12, null), 6)
  assert.equal(clampSeek(20, 12, null), 11.95)
  assert.equal(clampSeek(-3, 12, null), 0)
  assert.equal(clampSeek(20, 12, 9), 8.95)
  assert.equal(clampSeek(Number.NaN, 12, null), 0)
  assert.equal(clampSeek(5, 0, null), 0)
})

test('the live estimate floors short texts and tracks long ones', () => {
  assert.equal(estimateSpeechDuration(''), 0)
  assert.equal(estimateSpeechDuration('Привет'), 2)
  assert.equal(estimateSpeechDuration('x'.repeat(120)), 10)
})

test('the player appends WebM chunks, seeks in the buffer and keeps rate and mute', async () => {
  const env = install()
  try {
    const http = env.stubFetch()
    const states = []
    const player = new SpeechPlayer({
      onChange: state => { states.push(state) }, rate: 1.5, volume: 0.4, muted: false,
    })
    const text = 'Привет, это очень длинный ответ, который всё ещё синтезируется'
    const running = player.start({ text })
    assert.equal(env.audios[0].playbackRate, 1.5, 'the global rate survives attaching the source')
    http.push(Uint8Array.from([1, 2, 3, 4]))
    await new Promise(resolve => { setImmediate(resolve) })
    const live = player.snapshot()
    assert.equal(live.status, 'playing', live.error ?? '')
    assert.equal(live.buffered, 3)
    assert.equal(live.duration, estimateSpeechDuration(text))
    assert.ok(live.duration > live.buffered, 'the received band leaves room for the remainder')

    player.seek(20)
    assert.equal(env.audios[0].currentTime, 2.95)
    player.setRate(1.8)
    player.setMuted(true)
    assert.equal(env.audios[0].playbackRate, 1.8)
    assert.equal(env.audios[0].volume, 0.4)
    assert.equal(env.audios[0].muted, true)
    player.setMuted(false)
    assert.equal(env.audios[0].muted, false)
    assert.equal(env.audios[0].volume, 0.4)

    http.push(Uint8Array.from([5, 6]))
    http.close()
    await running
    assert.equal(player.finished, true)
    assert.equal(player.snapshot().duration, 12)
    assert.deepEqual(env.sources[0].buffer.appended.map(b => [...b]), [[1, 2, 3, 4], [5, 6]])
    assert.equal(env.sources[0].ended, true)
    assert.equal(player.snapshot().status, 'playing')
    player.close()
  } finally {
    env.restore()
  }
})

test('a pause before the element plays reports paused, not loading', async () => {
  const env = install()
  try {
    // The element never emits a pause event before its first play: the state
    // has to come from the intent, or the card stays on "Preparing" forever.
    globalThis.fetch = () => new Promise(() => {})
    const player = new SpeechPlayer({ onChange: () => {} })
    void player.start({ text: 'Привет' })
    assert.equal(player.snapshot().status, 'loading')
    player.pause()
    assert.equal(player.snapshot().status, 'paused')
    player.close()
  } finally {
    env.restore()
  }
})

test('a finished take replays from the start and a blob fallback stays seekable', async () => {
  const env = install()
  try {
    globalThis.fetch = async () => ({ ok: true, body: null })
    const states = []
    const player = new SpeechPlayer({ onChange: state => { states.push(state) } })
    await player.start({ text: 'Привет' })
    assert.equal(player.snapshot().status, 'error')
    assert.equal(player.snapshot().errorCode, 'generic')

    const blob = new Blob(['wav'])
    await player.playBlob(blob)
    assert.equal(player.snapshot().status, 'playing')
    assert.equal(player.snapshot().duration, 12)
    env.audios[0].ended = true
    env.audios[0].paused = true
    env.audios[0].emit('ended')
    assert.equal(player.snapshot().status, 'ended')
    player.seek(0)
    assert.equal(player.snapshot().status, 'paused')
    player.close()
  } finally {
    env.restore()
  }
})
test('timings updates reach the listener while the take is still loading', async () => {
  const env = install()
  try {
    const http = env.stubFetch()
    const updates = []
    let releaseLoader
    const loaderGate = new Promise(resolve => { releaseLoader = resolve })
    const first = {
      text: 'Привет', words: [{ start: 0, end: 0.4, startChar: 0, endChar: 6 }], complete: false,
    }
    const second = {
      text: 'Привет', words: [{ start: 0, end: 0.4, startChar: 0, endChar: 6 }], complete: true,
    }
    const player = new SpeechPlayer({
      onChange: () => {},
      loadTimings: async (request, onTimings) => {
        onTimings?.(first)
        await loaderGate
        onTimings?.(second)
        return second
      },
      onTimings: timings => { updates.push(timings) },
    })
    const running = player.start({ text: 'Привет' })
    await new Promise(resolve => { setImmediate(resolve) })
    assert.deepEqual(updates, [first], 'the first update arrives before the loader finishes')
    releaseLoader()
    http.push(Uint8Array.from([1, 2]))
    http.close()
    await running
    assert.deepEqual(updates, [first, second], 'the final update is delivered once')
    player.close()
  } finally {
    env.restore()
  }
})

test('a single-shot loader still reports its result once', async () => {
  const env = install()
  try {
    const http = env.stubFetch()
    const updates = []
    const timings = {
      text: 'Привет', words: [{ start: 0, end: 0.4, startChar: 0, endChar: 6 }],
    }
    const player = new SpeechPlayer({
      onChange: () => {},
      loadTimings: async () => timings,
      onTimings: value => { updates.push(value) },
    })
    const running = player.start({ text: 'Привет' })
    http.push(Uint8Array.from([1, 2]))
    http.close()
    await running
    assert.deepEqual(updates, [timings])
    player.close()
  } finally {
    env.restore()
  }
})
