import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { readPlayerPrefs, setHighlightPref } from '../lib/node/client/player-prefs.js'
import {
  excerptOf, SpeechSessionStore,
} from '../lib/node/client/speech-session.js'

beforeEach(() => { setHighlightPref(false) })
afterEach(() => { setHighlightPref(false) })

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
  position() { return this.state.currentTime }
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

function mountAnswers(wordsById) {
  const painted = new Map()
  const holders = new Map()
  for (const [messageId, words] of Object.entries(wordsById)) {
    const row = {
      nodeType: 1, tagName: 'P', parentElement: null, isConnected: true,
      childNodes: [], getClientRects: () => [{}], checkVisibility: () => true,
      closest: () => null,
    }
    const textNode = { nodeType: 3, data: words, parentElement: row, isConnected: true }
    row.childNodes = [textNode]
    holders.set(messageId, { closest: () => row })
  }
  globalThis.CSS = {
    escape: value => value,
    highlights: {
      set: (name, value) => { painted.set(name, value) },
      delete: name => painted.delete(name),
      get: name => painted.get(name),
    },
  }
  globalThis.Highlight = class { constructor(...ranges) { this.ranges = ranges } }
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 }
  globalThis.document = {
    querySelectorAll: selector => {
      const found = [...holders.entries()].find(([id]) => selector.includes(`"${id}"`))
      return found === undefined ? [] : [found[1]]
    },
    createRange: () => ({
      startContainer: null, startOffset: 0, endOffset: 0,
      setStart(node, offset) { this.startContainer = node; this.startOffset = offset },
      setEnd(node, offset) { this.endContainer = node; this.endOffset = offset },
      collapse() { this.endContainer = this.startContainer; this.endOffset = this.startOffset },
      toString() { return this.startContainer.data.slice(this.startOffset, this.endOffset) },
    }),
  }
  return {
    painted,
    text: () => painted.get('ru-tts-current-word')?.ranges[0]?.toString() ?? null,
    dispose() {
      delete globalThis.CSS
      delete globalThis.Highlight
      delete globalThis.Node
      delete globalThis.document
    },
  }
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


test('the highlight toggle is inert without the CSS Custom Highlight API', () => {
  const { session } = store()
  session.setEntries(entries)
  session.play('a')
  assert.equal(session.highlightSupported(), false)
  session.setHighlight(true)
  assert.equal(session.highlightEnabled(), false)
  session.closeAll()
})

test('answerMounted follows the visible answer row', () => {
  const row = {
    nodeType: 1, tagName: 'P', parentElement: null, isConnected: true,
    childNodes: [], getClientRects: () => [{}], checkVisibility: () => true,
    closest: () => null,
  }
  const holder = { closest: () => row }
  globalThis.CSS = { escape: value => value }
  globalThis.document = { querySelectorAll: () => [holder] }
  try {
    const { session } = store()
    session.setEntries(entries)
    session.play('a')
    assert.equal(session.answerMounted(), true)
    globalThis.document.querySelectorAll = () => []
    assert.equal(session.answerMounted(), false, 'a virtualized row is not mounted')
    session.closeAll()
  } finally {
    delete globalThis.CSS
    delete globalThis.document
  }
})

test('the latch follows the preference across takes and sessions, and clears on close', async () => {
  const painted = new Map()
  globalThis.CSS = { escape: value => value, highlights: {
    set: (name, value) => { painted.set(name, value) },
    delete: name => { const had = painted.has(name); painted.delete(name); return had },
  } }
  globalThis.Highlight = class { constructor(...ranges) { this.ranges = ranges } }
  globalThis.document = { querySelectorAll: () => [] }
  try {
    const { session, made } = store()
    session.setEntries(entries)
    session.play('a')
    assert.equal(session.highlightSupported(), true)
    assert.equal(typeof made[0].options.loadTimings, 'function')
    assert.equal(typeof made[0].options.onTimings, 'function')

    session.setHighlight(true)
    assert.equal(session.highlightEnabled(), true)
    assert.equal(readPlayerPrefs().highlight, true, 'the toggle stores the preference')
    session.play('a')
    assert.equal(session.highlightEnabled(), true, 'resuming the same take keeps the latch')

    session.play('b')
    assert.equal(session.highlightEnabled(), true, 'another take inherits the preference')

    session.previous()
    assert.equal(session.getState().activeId, 'a')
    assert.equal(session.highlightEnabled(), true, 'previous keeps the latch')
    session.next()
    assert.equal(session.getState().activeId, 'b')
    assert.equal(session.highlightEnabled(), true, 'next keeps the latch')

    made[1].emit({ status: 'ended', playing: false, ended: true })
    await new Promise(resolve => { setImmediate(resolve) })
    assert.equal(session.getState().activeId, 'c', 'playback auto-advanced to the last take')
    assert.equal(session.highlightEnabled(), true, 'auto-advance keeps the latch')

    session.closeAll()
    assert.equal(session.highlightEnabled(), false, 'closing the dock clears the paint')
    assert.equal(painted.size, 0)
    assert.equal(readPlayerPrefs().highlight, true, 'closing the dock keeps the preference')

    session.play('a')
    assert.equal(session.highlightEnabled(), true, 'a new start in the same session applies the preference')
    session.syncSession('another')
    assert.equal(session.highlightEnabled(), false, 'switching sessions clears the paint')
    assert.equal(painted.size, 0)
    session.setEntries(entries)
    session.play('b')
    assert.equal(session.highlightEnabled(), true, 'the next session applies the preference')

    session.setHighlight(false)
    assert.equal(readPlayerPrefs().highlight, false, 'turning it off clears the preference')
    session.play('c')
    assert.equal(session.highlightEnabled(), false, 'later takes stay unpainted')
  } finally {
    delete globalThis.CSS
    delete globalThis.Highlight
    delete globalThis.document
  }
})

test('a take error clears the paint without changing the preference', () => {
  const dom = mountAnswers({ a: 'first answer', b: 'second answer' })
  try {
    setHighlightPref(true)
    const { session, made } = store()
    session.setEntries(entries)
    session.play('a')
    assert.equal(session.highlightEnabled(), true)
    assert.equal(dom.text(), 'first', 'the active take is painted')

    made[0].emit({ status: 'error', error: 'synthesis failed' })
    assert.equal(session.highlightEnabled(), false, 'a failed take is not painted')
    assert.equal(dom.painted.size, 0, 'the error removes the registry paint')
    assert.equal(readPlayerPrefs().highlight, true, 'the error does not clear the preference')

    session.setHighlight(false)
    assert.equal(readPlayerPrefs().highlight, false, 'turning it off after an error clears the preference')
    session.play('b')
    assert.equal(session.highlightEnabled(), false, 'the next take stays unpainted')
    session.closeAll()
  } finally {
    dom.dispose()
  }
})

test('switching takes drops the previous paint synchronously', () => {
  const dom = mountAnswers({ a: 'first answer', b: 'second answer' })
  try {
    setHighlightPref(true)
    const { session } = store()
    session.setEntries(entries)
    session.play('a')
    assert.equal(dom.text(), 'first')

    session.next()
    assert.equal(dom.text(), 'second', 'next replaces the painted word without waiting for a frame')
    session.previous()
    assert.equal(dom.text(), 'first', 'previous replaces the painted word without waiting for a frame')
    session.closeAll()
    assert.equal(dom.painted.size, 0)
  } finally {
    dom.dispose()
  }
})


test('timings that arrived for a background take paint when it returns', () => {
  const row = {
    nodeType: 1, tagName: 'P', parentElement: null, isConnected: true,
    childNodes: [], getClientRects: () => [{}], checkVisibility: () => true,
    closest: () => null,
  }
  const textNode = { nodeType: 3, data: 'first second', parentElement: row, isConnected: true }
  row.childNodes = [textNode]
  const holder = { closest: () => row }
  const painted = new Map()
  globalThis.CSS = {
    escape: value => value,
    highlights: {
      set: (name, value) => { painted.set(name, value) },
      delete: name => painted.delete(name),
      get: name => painted.get(name),
    },
  }
  globalThis.Highlight = class { constructor(...ranges) { this.ranges = ranges } }
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 }
  globalThis.document = {
    querySelectorAll: () => [holder],
    createRange: () => ({
      startContainer: null,
      startOffset: 0,
      endOffset: 0,
      setStart(node, offset) { this.startContainer = node; this.startOffset = offset },
      setEnd(node, offset) { this.endContainer = node; this.endOffset = offset },
      collapse() { this.endContainer = this.startContainer; this.endOffset = this.startOffset },
      toString() { return this.startContainer.data.slice(this.startOffset, this.endOffset) },
    }),
  }
  try {
    const { session, made } = store()
    session.setEntries(entries)
    session.play('a')
    session.play('b')
    made[0].options.onTimings({
      text: 'first second',
      words: [
        { start: 0, end: 0.4, startChar: 0, endChar: 5 },
        { start: 0.4, end: 1, startChar: 6, endChar: 12 },
      ],
    })
    session.play('a')
    assert.equal(made.length, 2, 'the cached player is reused, so timings are not refetched')
    made[0].seek(0.5)
    session.setHighlight(true)
    assert.equal(painted.size, 1)
    const paintedRange = painted.get('ru-tts-current-word').ranges[0]
    assert.equal(paintedRange.toString(), 'second', 'the stored timings decide the word')
    session.setHighlight(false)
    assert.equal(painted.size, 0)
    session.closeAll()
  } finally {
    delete globalThis.CSS
    delete globalThis.Highlight
    delete globalThis.Node
    delete globalThis.document
  }
})
test('streamed timings updates repaint the active take as they arrive', () => {
  const dom = mountAnswers({ a: 'first answer' })
  try {
    setHighlightPref(true)
    const { session, made } = store()
    session.setEntries(entries)
    session.play('a')
    made[0].seek(0.5)
    session.setHighlight(true)
    assert.equal(dom.text(), 'first', 'without timings the first word is marked')

    made[0].options.onTimings({
      text: 'first answer',
      words: [
        { start: 0, end: 0.4, startChar: 0, endChar: 5 },
        { start: 0.4, end: 1, startChar: 6, endChar: 12 },
      ],
      complete: false,
    })
    assert.equal(dom.text(), 'answer', 'the first update moves the paint without a new press')
    // Past the last arrived word while incomplete: the paint holds that word.
    made[0].seek(5)
    session.setHighlight(true)
    assert.equal(dom.text(), 'answer', 'incomplete timings hold the last known word')

    made[0].options.onTimings({
      text: 'first answer',
      words: [
        { start: 0, end: 0.4, startChar: 0, endChar: 5 },
        { start: 0.4, end: 1, startChar: 6, endChar: 12 },
      ],
      complete: true,
    })
    made[0].seek(0.5)
    session.setHighlight(true)
    assert.equal(dom.text(), 'answer', 'the final update keeps the current word')
    made[0].seek(5)
    session.setHighlight(true)
    assert.equal(dom.text(), 'first', 'completed timings keep the past-the-end fallback')
    session.closeAll()
  } finally {
    dom.dispose()
  }
})
