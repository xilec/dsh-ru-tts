import assert from 'node:assert/strict'
import test from 'node:test'
import { initialPlayerState, reducePlayerState } from '../lib/node/client/player-state.js'

const start = takeId => ({ type: 'start', takeId })
const frame = takeId => ({ type: 'frame', takeId })

test('the first frame starts playback from the connecting state', () => {
  const connecting = reducePlayerState(initialPlayerState, start('a'))
  assert.equal(connecting.phase, 'connecting')
  assert.equal(connecting.takeId, 'a')
  const playing = reducePlayerState(connecting, frame('a'))
  assert.equal(playing.phase, 'playing')
  assert.equal(playing.frames, 1)
  assert.equal(reducePlayerState(playing, frame('a')).frames, 2)
})

test('pause and resume keep the same take and the frame count', () => {
  const playing = reducePlayerState(reducePlayerState(initialPlayerState, start('a')), frame('a'))
  const paused = reducePlayerState(playing, { type: 'pause', takeId: 'a' })
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.frames, playing.frames)
  assert.equal(reducePlayerState(paused, { type: 'pause', takeId: 'a' }), paused)
  assert.equal(reducePlayerState(paused, { type: 'resume', takeId: 'a' }).phase, 'playing')
})

test('completion waits for the scheduled audio to drain', () => {
  const playing = reducePlayerState(reducePlayerState(initialPlayerState, start('a')), frame('a'))
  const ending = reducePlayerState(playing, { type: 'finish', takeId: 'a' })
  assert.equal(ending.phase, 'ending')
  assert.equal(reducePlayerState(ending, { type: 'drained', takeId: 'a' }).phase, 'ended')
  assert.equal(reducePlayerState(ending, { type: 'drained', takeId: 'b' }), ending)
})

test('a new take cancels the previous one and stale events cannot revive it', () => {
  const playing = reducePlayerState(reducePlayerState(initialPlayerState, start('a')), frame('a'))
  const next = reducePlayerState(playing, start('b'))
  assert.deepEqual(next, { phase: 'connecting', takeId: 'b', frames: 0, code: null })
  assert.equal(reducePlayerState(next, frame('a')), next)
  assert.equal(reducePlayerState(next, { type: 'fail', takeId: 'a', code: 'engine-failed' }), next)
  assert.equal(reducePlayerState(next, { type: 'stop', takeId: 'a' }), next)
})

test('failures publish a stable code and stop returns to the shared idle snapshot', () => {
  const failed = reducePlayerState(
    reducePlayerState(initialPlayerState, start('a')),
    { type: 'fail', takeId: 'a', code: 'timeout' },
  )
  assert.equal(failed.phase, 'error')
  assert.equal(failed.code, 'timeout')
  assert.equal(reducePlayerState(failed, { type: 'stop' }), initialPlayerState)
  assert.equal(reducePlayerState(initialPlayerState, { type: 'stop' }), initialPlayerState)
  const connecting = reducePlayerState(initialPlayerState, start('a'))
  assert.equal(reducePlayerState(connecting, start('a')), connecting)
})
