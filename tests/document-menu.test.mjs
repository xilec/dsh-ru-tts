import assert from 'node:assert/strict'
import test from 'node:test'
import { documentMenuActions } from '../lib/node/client/context-menu.js'

/** A host double recording what the action did. */
function host({ active = false } = {}) {
  const calls = []
  return {
    calls,
    isActive: (sessionId, path) => {
      calls.push(['isActive', sessionId, path])
      return active
    },
    stop: () => { calls.push(['stop']) },
    open: (sessionId, path) => { calls.push(['open', sessionId, path]) },
    start: (sessionId, path) => { calls.push(['start', sessionId, path]) },
  }
}

const labels = { read: 'Read aloud', stop: 'Stop reading' }

test('a document offers one read action that opens and starts it', () => {
  const target = { sessionId: 's1', path: '/w/docs/notes.md' }
  const action = host()
  const actions = documentMenuActions(target, action, labels)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].id, 'read')
  assert.equal(actions[0].label, 'Read aloud')
  assert.equal(actions[0].icon.key, 'ru-tts.document')
  actions[0].run()
  assert.deepEqual(action.calls, [
    ['isActive', 's1', '/w/docs/notes.md'],
    ['open', 's1', '/w/docs/notes.md'],
    ['start', 's1', '/w/docs/notes.md'],
  ])
})

test('the active document offers stop instead', () => {
  const action = host({ active: true })
  const actions = documentMenuActions({ sessionId: 's1', path: '/w/docs/notes.txt' }, action, labels)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].id, 'stop')
  assert.equal(actions[0].label, 'Stop reading')
  actions[0].run()
  assert.deepEqual(action.calls, [['isActive', 's1', '/w/docs/notes.txt'], ['stop']])
})

test('a file this plugin does not read offers nothing', () => {
  for (const path of ['/w/docs/report.pdf', '/w/img/a.png', '/w/docs/notes.md.bak']) {
    const action = host()
    assert.equal(documentMenuActions({ sessionId: 's1', path }, action, labels).length, 0)
    assert.deepEqual(action.calls, [])
  }
})
