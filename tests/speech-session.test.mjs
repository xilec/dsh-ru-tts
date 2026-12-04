import assert from 'node:assert/strict'
import test from 'node:test'
import {
  excerptOf, SpeechSessionStore,
} from '../lib/node/client/speech-session.js'

class FakePlayer {
  constructor(options) {
    this.options = options
    this.started = []
    this.state = {
      status: 'playing', playing: true, ended: false, currentTime: 0,
      duration: 10, buffered: 10, buffering: false, error: null, errorCode: null,
    }
    this.rate = options.rate
    this.volume = options.volume
    this.muted = options.muted
    this.closed = false
    this.blobs = []
  }

  snapshot() { return { ...this.state } }

  async start(request) { this.started.push(request) }

  emit(patch) {
    this.state = { ...this.state, ...patch }
    this.options.onChange(this.snapshot())
  }

  pause() { this.emit({ playing: false }) }
  resume() { this.emit({ playing: true }) }
  toggle() { this.emit({ playing: !this.state.playing }) }
  seek(seconds) { this.emit({ currentTime: seconds }) }
  setRate(rate) { this.rate = rate }
  setVolume(volume) { this.volume = volume }
  setMuted(muted) { this.muted = muted }
  close() { this.closed = true }
  async playBlob(blob) { this.blobs.push(blob) }
}

function store(overrides = {}) {
  const made = []
  const fallbackRequests = []
  const session = new SpeechSessionStore(
    options => {
      const player = new FakePlayer(options)
      made.push(player)
      return player
    },
    async request => {
      fallbackRequests.push(request)
      return new Blob(['wav'])
    },
    ...Object.values(overrides),
  )
  return { session, made, fallbackRequests }
}

const entries = [
  { messageId: 'a', text: 'first', excerpt: 'first' },
  { messageId: 'b', text: 'second', excerpt: 'second' },
  { messageId: 'c', text: 'third', excerpt: 'third' },
]

test('excerptOf folds whitespace and cuts long answers', () => {
  assert.equal(excerptOf('  a\n b  '), 'a b')
  assert.ok(excerptOf('word '.repeat(40)).endsWith('…'))
  assert.ok(excerptOf('word '.repeat(40)).length <= 90)
})

test('the queue store plays, advances and synthesizes missing takes', async () => {
  const { session, made } = store()
  session.setEntries(entries)
  session.play('a')
  assert.equal(session.getState().activeId, 'a')
  assert.equal(made.length, 1)
  assert.deepEqual(made[0].started, [{ text: 'first' }])

  session.next()
  assert.equal(session.getState().activeId, 'b')
  assert.equal(made.length, 2)
  session.previous()
  assert.equal(session.getState().activeId, 'a')
  assert.equal(made.length, 2, 'a played take is reused')

  made[0].emit({ status: 'ended', playing: false, ended: true })
  await new Promise(resolve => { setImmediate(resolve) })
  assert.equal(session.getState().activeId, 'b', 'a natural end advances forward')

  made[1].emit({ status: 'ended', playing: false, ended: true })
  await new Promise(resolve => { setImmediate(resolve) })
  assert.equal(session.getState().activeId, 'c')
  made[2].emit({ status: 'ended', playing: false, ended: true })
  await new Promise(resolve => { setImmediate(resolve) })
  assert.equal(session.getState().activeId, 'c', 'the queue end stays put')
  assert.equal(session.getState().player?.currentTime, 0, 'the final take resets to its start')
  session.closeAll()
})

test('mute, rate and volume reach every cached take and close stops all audio', () => {
  const { session, made } = store()
  session.setEntries(entries)
  session.play('a')
  session.play('b')
  session.setRate(1.5)
  session.setVolume(0.3)
  session.toggleMuted()
  for (const player of made) {
    assert.equal(player.rate, 1.5)
    assert.equal(player.volume, 0.3)
    assert.equal(player.muted, true)
  }
  assert.equal(session.getState().muted, true)
  session.setMuted(false)
  assert.equal(made[0].muted, false)
  session.closeAll()
  assert.equal(session.getState().activeId, null)
  assert.ok(made.every(player => player.closed))
})

test('a browser without media source falls back to the one-shot route', async () => {
  const { session, made, fallbackRequests } = store()
  session.setEntries(entries)
  session.play('a')
  made[0].emit({ status: 'error', errorCode: 'unsupported', error: 'no MSE' })
  await new Promise(resolve => { setImmediate(resolve) })
  await new Promise(resolve => { setImmediate(resolve) })
  assert.deepEqual(fallbackRequests, [{ text: 'first' }])
  assert.equal(made[0].blobs.length, 1)
  session.closeAll()
})
