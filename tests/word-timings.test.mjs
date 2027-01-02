/**
 * Word timings: wire parsing, cache parsing and the serializer. The painter
 * and the routes depend on malformed entries being dropped here, not later.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseTakeTimings, parseWordTimings, serializeTakeTimings, serializeTakeTimingsLine,
} from '../lib/node/word-timings.js'

test('parseWordTimings reads the snake_case wire fields', () => {
  assert.deepEqual(parseWordTimings([
    { start: 0.02, end: 0.4, start_char: 0, end_char: 3 },
    { start: 0.4, end: 0.8, start_char: 4, end_char: 9 },
  ]), [
    { start: 0.02, end: 0.4, startChar: 0, endChar: 3 },
    { start: 0.4, end: 0.8, startChar: 4, endChar: 9 },
  ])
  assert.deepEqual(parseWordTimings(undefined), [])
  assert.deepEqual(parseWordTimings([null, 1, 'x']), [])
})

test('parseWordTimings drops malformed, unsorted and overlapping entries', () => {
  const words = parseWordTimings([
    { start: 0.0, end: 0.3, start_char: 0, end_char: 3 },
    { start: 0.3, end: 0.4, start_char: 2, end_char: 5 }, // overlaps the first
    { start: 0.5, end: 0.5, start_char: 6, end_char: 6 }, // empty range
    { start: 0.6, end: 0.7, start_char: 7.5, end_char: 9 }, // non-integer
    { start: 0.8, end: 0.9, start_char: 9, end_char: 12 },
  ])
  assert.deepEqual(words.map(word => word.startChar), [0, 9])
})

test('parseTakeTimings accepts both field spellings and checks the text length', () => {
  const camel = {
    text: 'Привет мир',
    words: [
      { start: 0.1, end: 0.4, startChar: 0, endChar: 6 },
      { start: 0.4, end: 0.7, startChar: 7, endChar: 9 },
    ],
  }
  assert.deepEqual(parseTakeTimings(camel), camel)
  assert.deepEqual(parseTakeTimings({
    text: 'Привет мир',
    words: [
      { start: 0.1, end: 0.4, start_char: 0, end_char: 6 },
      { start: 0.4, end: 0.7, start_char: 7, end_char: 99 }, // past the text
    ],
  }), { text: 'Привет мир', words: [{ start: 0.1, end: 0.4, startChar: 0, endChar: 6 }] })
})

test('parseTakeTimings rejects a payload without usable words', () => {
  assert.equal(parseTakeTimings(null), null)
  assert.equal(parseTakeTimings({ words: [] }), null)
  assert.equal(parseTakeTimings({ text: 'мир', words: [] }), null)
  assert.equal(parseTakeTimings({ text: 42, words: [] }), null)
})

test('serializeTakeTimings round-trips through parseTakeTimings', () => {
  const timings = {
    text: 'Привет мир',
    words: [
      { start: 0.1, end: 0.4, startChar: 0, endChar: 6 },
      { start: 0.4, end: 0.7, startChar: 7, endChar: 9 },
    ],
  }
  const raw = serializeTakeTimings(timings)
  assert.deepEqual(parseTakeTimings(JSON.parse(raw)), timings)
  assert.equal(raw.includes('start_char'), false, 'the cache file uses camelCase')
})
test('parseTakeTimings keeps an explicit incomplete flag and drops a complete one', () => {
  const partial = parseTakeTimings({
    text: 'Привет мир',
    words: [{ start: 0.1, end: 0.4, startChar: 0, endChar: 6 }],
    complete: false,
  })
  assert.equal(partial?.complete, false)
  const final = parseTakeTimings({
    text: 'Привет мир',
    words: [{ start: 0.1, end: 0.4, startChar: 0, endChar: 6 }],
    complete: true,
  })
  assert.equal(final?.complete, undefined, 'final timings keep the stored shape')
  assert.equal('complete' in final, false)
})

test('serializeTakeTimingsLine writes one NDJSON line with the complete flag', () => {
  const timings = {
    text: 'Привет мир',
    words: [{ start: 0.1, end: 0.4, startChar: 0, endChar: 6 }],
  }
  assert.equal(
    serializeTakeTimingsLine(timings, false),
    `${JSON.stringify({ ...timings, complete: false })}\n`,
  )
  assert.equal(
    serializeTakeTimingsLine(timings, true),
    `${JSON.stringify({ ...timings, complete: true })}\n`,
  )
  assert.equal(
    serializeTakeTimings(timings),
    JSON.stringify({ text: timings.text, words: timings.words }),
    'the cache file never stores the stream flag',
  )
})
