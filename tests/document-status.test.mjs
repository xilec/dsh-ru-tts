import assert from 'node:assert/strict'
import test from 'node:test'

import { documentStatusKey } from '../lib/node/client/document-status.js'

/** A take with the given player status and text. */
function state(status, { text = 'текст', preparing = false } = {}) {
  return { preparing, text, player: status === undefined ? null : { status } }
}

test('the card names what the take is doing', () => {
  assert.equal(documentStatusKey(state(undefined, { text: null })), 'docStopped')
  assert.equal(documentStatusKey(state(undefined)), 'docStopped')
  assert.equal(documentStatusKey(state(undefined, { preparing: true })), 'docPreparing')
  assert.equal(documentStatusKey(state('loading')), 'docPreparing')
  assert.equal(documentStatusKey(state('playing')), 'docPlaying')
  assert.equal(documentStatusKey(state('paused')), 'docPaused')
  assert.equal(documentStatusKey(state('ended')), 'docEnded')
  assert.equal(documentStatusKey(state('error')), 'docStopped')
  assert.equal(documentStatusKey(state('cancelled')), 'docStopped')
})

test('a take without a player reads as stopped; a loading one as preparing', () => {
  assert.equal(documentStatusKey(state(undefined, { text: null, preparing: false })), 'docStopped')
  assert.equal(documentStatusKey(state(undefined, { text: '_' })), 'docStopped')
  assert.equal(documentStatusKey(state('loading', { text: null })), 'docPreparing')
})
