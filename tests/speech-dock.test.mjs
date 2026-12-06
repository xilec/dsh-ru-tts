import test from 'node:test'
import assert from 'node:assert/strict'
import { clampSeek } from '../lib/node/client/speech-player.js'
import { excerptOf } from '../lib/node/client/speech-session.js'

test('clampSeek keeps seeks inside buffered audio while the take is live', () => {
  assert.equal(clampSeek(4, 2, null), 1.95)
  assert.equal(clampSeek(-1, 2, null), 0)
  assert.equal(clampSeek(Number.NaN, 2, null), 0)
  assert.equal(clampSeek(1, 2, null), 1)
})

test('clampSeek uses the finite duration after the stream ends', () => {
  assert.equal(clampSeek(10, 4, 3), 2.95)
  assert.equal(clampSeek(1, 0, 0), 0)
})

test('excerptOf flattens whitespace and truncates on a word boundary', () => {
  assert.equal(excerptOf('  первый\n\nвторой  '), 'первый второй')
  const long = 'слово '.repeat(30)
  const excerpt = excerptOf(long)
  assert.ok(excerpt.length <= 90)
  assert.ok(excerpt.endsWith('слово…'))
})
