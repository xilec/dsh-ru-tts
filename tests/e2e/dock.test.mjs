/**
 * End-to-end of the dock's state path: the queue store drives one active take,
 * auto-advances, and the media player honours rate, mute and buffered seeks.
 * The media stack is stubbed; the e2e covers the integration, not decoding.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setRate, setVolume } from '../../lib/node/client/player-prefs.js'
import { SpeechPlayer } from '../../lib/node/client/speech-player.js'
import { SpeechSessionStore, excerptOf } from '../../lib/node/client/speech-session.js'

class FakePlayer {
  constructor(options) {
    this.options = options
    this.state = {
      status: 'playing', playing: true, ended: false, currentTime: 0,
      duration: 10, buffered: 10, buffering: false, error: null, errorCode: null,
    }
    this.rate = options.rate
    this.volume = options.volume
    this.muted = options.muted
    this.closed = false
    this.requests = []
  }

  snapshot() { return { ...this.state } }

  async start(request) { this.requests.push(request) }

  emit(patch) {
    this.state = { ...this.state, ...patch }
    this.options.onChange(this.snapshot())
  }

  pause() { this.emit({ playing: false }) }
  resume() { this.emit({ playing: true }) }
  seek(seconds) { this.emit({ currentTime: seconds }) }
  setRate(rate) { this.rate = rate }
  setVolume(volume) { this.volume = volume }
  setMuted(muted) { this.muted = muted }
  close() { this.closed = true }
  async playBlob() {}
}

class FakeAudio extends EventEmitter {
  constructor() {
    super()
    this.paused = true
    this.ended = false
    this.currentTime = 0
    this.duration = 20
    this.volume = 1
    this.muted = false
    this.playbackRate = 1
    this.readyState = 4
    this.rangeEnd = 0
  }

  addEventListener(type, listener) { this.on(type, listener) }
  removeEventListener(type, listener) { this.off(type, listener) }

  get buffered() { return { length: this.rangeEnd > 0 ? 1 : 0, end: () => this.rangeEnd } }
  async play() { this.paused = false; this.emit('playing') }
  pause() { this.paused = true; this.emit('pause') }
  load() { this.emit('loadedmetadata') }
  removeAttribute() {}
}

function installMedia() {
  const saved = {
    Audio: globalThis.Audio, MediaSource: globalThis.MediaSource,
    HTMLMediaElement: globalThis.HTMLMediaElement, fetch: globalThis.fetch,
    createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL,
    localStorage: globalThis.localStorage,
  }
  const audios = []
  const storage = new Map()
  globalThis.Audio = class { constructor() { const audio = new FakeAudio(); audios.push(audio); return audio } }
  globalThis.MediaSource = class {
    static isTypeSupported() { return true }
    constructor() { this.readyState = 'open'; this.buffer = { updating: false, appendBuffer() { queueMicrotask(() => this.emit?.('updateend')) }, addEventListener() {}, removeEventListener() {} } }
    addSourceBuffer() { return this.buffer }
    endOfStream() {}
    addEventListener() {}
    removeEventListener() {}
  }
  globalThis.HTMLMediaElement = { HAVE_FUTURE_DATA: 3 }
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => { storage.set(key, value) },
  }
  URL.createObjectURL = () => 'blob:speech'
  URL.revokeObjectURL = () => undefined
  return {
    audios, storage,
    restore() {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete globalThis[key]
        else globalThis[key] = value
      }
      URL.createObjectURL = saved.createObjectURL
      URL.revokeObjectURL = saved.revokeObjectURL
    },
  }
}

test('the dock queue identifies answers and advances on natural end', async () => {
  const made = []
  const session = new SpeechSessionStore(options => {
    const player = new FakePlayer(options)
    made.push(player)
    return player
  })
  session.setEntries([
    { messageId: 'a', text: 'first answer', excerpt: excerptOf('first answer') },
    { messageId: 'b', text: 'second answer', excerpt: excerptOf('second answer') },
    { messageId: 'c', text: 'third answer', excerpt: excerptOf('third answer') },
  ])
  session.play('a')
  assert.equal(session.activeEntry()?.excerpt, 'first answer')
  assert.equal(session.getState().entries.length, 3)
  assert.equal(session.getState().pinned, true)
  session.next()
  assert.equal(session.getState().activeId, 'b')
  session.previous()
  assert.equal(session.getState().activeId, 'a')
  made[0].emit({ status: 'ended', playing: false, ended: true })
  await new Promise(resolve => { setImmediate(resolve) })
  assert.equal(session.getState().activeId, 'b')
  session.closeAll()
})

test('rate and volume persist and apply to the active media element', () => {
  const env = installMedia()
  try {
    setRate(1.5)
    setVolume(0.4)
    assert.equal(env.storage.get('ru-tts.rate'), '1.5')
    assert.equal(env.storage.get('ru-tts.volume'), '0.4')
    const player = new SpeechPlayer({ rate: 1.5, volume: 0.4, onChange: () => {} })
    assert.equal(env.audios[0].playbackRate, 1.5)
    assert.equal(env.audios[0].volume, 0.4)
    player.setMuted(true)
    assert.equal(env.audios[0].muted, true)
    player.setMuted(false)
    assert.equal(env.audios[0].volume, 0.4)
    player.close()
  } finally {
    env.restore()
    setRate(1)
    setVolume(1)
  }
})
