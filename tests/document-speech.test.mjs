import assert from 'node:assert/strict'
import test from 'node:test'
import { DocumentSpeechStore, documentTakeRunning } from '../lib/node/client/document-speech.js'
import { DocumentError } from '../lib/node/client/document-text.js'

/** A player double that records every request and reports state changes. */
class FakePlayer {
  constructor(options) {
    this.options = options
    this.requests = []
    this.closed = false
    this.rate = options.rate
    this.volume = options.volume
    this.muted = options.muted
    this.state = {
      status: 'loading', playing: false, ended: false, currentTime: 0,
      duration: 0, buffered: 0, buffering: true, error: null, errorCode: null,
    }
  }

  snapshot() { return { ...this.state } }

  async start(request) {
    this.requests.push(request)
    this.emit({ status: 'playing', playing: true, buffering: false, duration: 12 })
  }

  emit(patch) {
    this.state = { ...this.state, ...patch }
    this.options.onChange(this.snapshot())
  }

  pause() { this.emit({ status: 'paused', playing: false }) }
  resume() { this.emit({ status: 'playing', playing: true }) }
  toggle() { this.emit({ status: 'playing', playing: !this.state.playing }) }
  seek(seconds) { this.emit({ currentTime: seconds }) }
  setRate(rate) { this.rate = rate }
  setVolume(volume) { this.volume = volume }
  setMuted(muted) { this.muted = muted }
  close() { this.closed = true }
}

/**
 * @param {object} options - reader script and stored voice.
 * @returns the store with its doubles.
 */
function makeStore({ read, voice = null } = {}) {
  const players = []
  const reads = []
  const writes = []
  const store = new DocumentSpeechStore(
    (options) => {
      const player = new FakePlayer(options)
      players.push(player)
      return player
    },
    async (sessionId, path, signal) => {
      reads.push({ sessionId, path, signal })
      return read === undefined ? { text: '# Заголовок\n\nТекст документа.', truncated: false } : read(sessionId, path, signal)
    },
    { read: () => voice, write: (next) => { writes.push(next) } },
  )
  return { store, players, reads, writes }
}

test('a selection is spoken as text without reading the file', async () => {
  const { store, players, reads } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/notes.md', selection: 'Выбранный текст' })
  assert.equal(reads.length, 0)
  const state = store.getState()
  assert.equal(state.selection, true)
  assert.equal(state.preparing, false)
  assert.equal(state.text, 'Выбранный текст')
  assert.deepEqual(players[0].requests, [
    { text: 'Выбранный текст', format: 'text', budget: 'document' },
  ])
})

test('a whole document is read once and spoken in its own format', async () => {
  const { store, players, reads } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/notes.md' })
  assert.deepEqual(reads.map(read => [read.sessionId, read.path]), [['s1', '/w/docs/notes.md']])
  const state = store.getState()
  assert.equal(state.document.title, 'notes.md')
  assert.equal(state.format, 'markdown')
  assert.equal(state.selection, false)
  assert.equal(players[0].requests[0].format, 'markdown')
  assert.equal(players[0].requests[0].budget, 'document')
  assert.equal(players[0].requests[0].text, '# Заголовок\n\nТекст документа.')
})

test('a plain-text document is declared as text', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/notes.txt' })
  assert.equal(players[0].requests[0].format, 'text')
})

test('the take reports that it is preparing until the text arrives', async () => {
  let release
  const pending = new Promise((resolve) => { release = resolve })
  const { store } = makeStore({ read: () => pending.then(text => ({ text, truncated: false })) })
  const started = store.start({ sessionId: 's1', path: '/w/docs/notes.md' })
  assert.equal(store.getState().preparing, true)
  assert.equal(store.getState().text, null)
  release('готовый текст')
  await started
  assert.equal(store.getState().preparing, false)
  assert.equal(store.getState().text, 'готовый текст')
})

test('a replaced document closes the player it replaced', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  await store.start({ sessionId: 's1', path: '/w/docs/b.txt' })
  assert.equal(players[0].closed, true)
  assert.equal(players[1].closed, false)
  assert.equal(players[1].requests[0].format, 'text')
  assert.equal(store.getState().document.title, 'b.txt')
})

test('stop keeps the document ready and play restarts it', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  store.stop()
  assert.equal(players[0].closed, true)
  assert.equal(store.getState().player, null)
  assert.equal(store.getState().document.title, 'a.md')
  assert.equal(store.getState().text, '# Заголовок\n\nТекст документа.')
  store.play()
  assert.equal(players.length, 2)
  assert.equal(players[1].requests[0].text, '# Заголовок\n\nТекст документа.')
})

test('close forgets the document and its text', async () => {
  const { store } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  store.close()
  const state = store.getState()
  assert.equal(state.document, null)
  assert.equal(state.text, null)
  assert.equal(state.player, null)
  assert.equal(state.failure, null)
})

test('a changed voice is remembered and restarts the same text', async () => {
  const { store, players, writes } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  assert.equal('voice' in players[0].requests[0], false)
  store.setVoice('ru_f1')
  assert.deepEqual(writes, ['ru_f1'])
  assert.equal(players[0].closed, true)
  assert.equal(players.length, 2)
  assert.equal(players[1].requests[0].voice, 'ru_f1')
  assert.equal(players[1].requests[0].text, players[0].requests[0].text)
  assert.equal(store.getState().voice, 'ru_f1')
})

test('a remembered voice is used by the first take', async () => {
  const { store, players } = makeStore({ voice: 'ru_m2' })
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  assert.equal(players[0].requests[0].voice, 'ru_m2')
})

test('an unreadable document fails with the unreadable code', async () => {
  const { store, players } = makeStore({
    read: () => Promise.reject(new DocumentError('workspace-file/not-found: no entry')),
  })
  await store.start({ sessionId: 's1', path: '/w/docs/gone.md' })
  const state = store.getState()
  assert.equal(state.preparing, false)
  assert.equal(state.failure.code, 'unreadable')
  assert.equal(state.failure.message.includes('workspace-file/not-found'), true)
  assert.equal(players.length, 0)
})

test('a document without speakable text is refused before synthesis', async () => {
  const { store, players } = makeStore({ read: () => Promise.resolve({ text: '   \n\n', truncated: false }) })
  await store.start({ sessionId: 's1', path: '/w/docs/blank.md' })
  assert.equal(store.getState().failure.code, 'empty')
  assert.equal(players.length, 0)
})

test('a player failure is reported with its engine code', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  players[0].emit({ status: 'error', playing: false, error: 'engine exploded', errorCode: 'engine-failed' })
  assert.deepEqual(store.getState().failure, { code: 'engine-failed', message: 'engine exploded' })
})

test('the active document matches either spelling of its path', async () => {
  const { store } = makeStore()
  assert.equal(store.isActive('s1', '/w/docs/a.md'), false)
  await store.start({ sessionId: 's1', path: 'docs/a.md' })
  assert.equal(store.isActive('s1', '/w/docs/a.md'), true)
  assert.equal(store.isActive('s1', 'docs/a.md'), true)
  assert.equal(store.isActive('s2', '/w/docs/a.md'), false)
  assert.equal(store.isActive('s1', '/w/docs/b.md'), false)
})

test('a paused take restarts paused when the voice changes', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  store.pause()
  assert.equal(store.getState().player?.status, 'paused')
  store.setVoice('ru_f1')
  assert.equal(store.getState().player?.status, 'paused', 'the restart does not resume')
  assert.equal(players.at(-1).requests[0].voice, 'ru_f1')
})

test('changing the voice on a stopped card only remembers it', async () => {
  const { store, players, writes } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  store.stop()
  const before = players.length
  store.setVoice('ru_f1')
  assert.equal(players.length, before, 'a stopped take does not start again')
  assert.deepEqual(writes, ['ru_f1'], 'the choice is remembered')
  assert.equal(store.getState().voice, 'ru_f1')
  store.play()
  assert.equal(players.at(-1).requests[0].voice, 'ru_f1', 'the next start uses it')
})

test('a stopped take is no longer active, though its document stays', async () => {
  const { store } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  assert.equal(store.isActive('s1', '/w/docs/a.md'), true)
  store.stop()
  assert.equal(store.isActive('s1', '/w/docs/a.md'), false, 'a stopped take offers the start again')
  assert.equal(store.getState().document?.title, 'a.md', 'the card keeps what it stopped on')
})

test('documentTakeRunning names the states that still produce audio', () => {
  const base = {
    document: null, text: null, format: 'markdown', selection: false, truncated: false,
    preparing: false, player: null, rate: 1, volume: 1, muted: false, voice: null, failure: null,
  }
  const player = status => ({ status, playing: status === 'playing', ended: status === 'ended', currentTime: 0, duration: 0, buffered: 0, buffering: status === 'loading', error: null, errorCode: null })
  assert.equal(documentTakeRunning(base), false, 'idle')
  assert.equal(documentTakeRunning({ ...base, preparing: true }), true, 'preparing')
  for (const status of ['loading', 'playing', 'paused']) {
    assert.equal(documentTakeRunning({ ...base, player: player(status) }), true, status)
  }
  for (const status of ['ended', 'error', 'stopped']) {
    assert.equal(documentTakeRunning({ ...base, player: player(status) }), false, status)
  }
})

test('playback settings reach the live player', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  store.setRate(1.5)
  store.setVolume(0.4)
  store.setMuted(true)
  assert.equal(players[0].rate, 1.5)
  assert.equal(players[0].volume, 0.4)
  assert.equal(players[0].muted, true)
  assert.equal(store.getState().muted, true)
  store.toggleMuted()
  assert.equal(store.getState().muted, false)
})

test('a paused document resumes through the same player', async () => {
  const { store, players } = makeStore()
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  store.toggle()
  assert.equal(players[0].state.status, 'paused')
  store.toggle()
  assert.equal(players[0].state.status, 'playing')
  store.seek(5)
  assert.equal(store.getState().player.currentTime, 5)
})

test('a document cut at the budget is reported as truncated', async () => {
  const { store } = makeStore({
    read: () => Promise.resolve({ text: 'обрезанный текст', truncated: true }),
  })
  await store.start({ sessionId: 's1', path: '/w/docs/long.txt' })
  assert.equal(store.getState().truncated, true)
  assert.equal(store.getState().text, 'обрезанный текст')
  store.close()
  assert.equal(store.getState().truncated, false)
})

test('the workspace reader can be mounted after the store exists', async () => {
  const players = []
  const store = new DocumentSpeechStore(
    (options) => {
      const player = new FakePlayer(options)
      players.push(player)
      return player
    },
    undefined,
    { read: () => null, write: () => {} },
  )
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  assert.equal(store.getState().failure.code, 'unreadable')
  assert.equal(players.length, 0)
  store.useReader(async () => ({ text: 'готовый текст', truncated: false }))
  await store.start({ sessionId: 's1', path: '/w/docs/a.md' })
  assert.equal(store.getState().failure, null)
  assert.equal(store.getState().text, 'готовый текст')
  assert.equal(players.length, 1)
})
