import test from 'node:test'
import assert from 'node:assert/strict'
import { OVERLAY_FLASH_MS, finishedVisibly, replyStatuses } from '../lib/node/client/overlay-state.js'

/** Build one reply row the overlay follows. */
function replyRow(nodeKey, status, overrides = {}) {
  return {
    nodeKey,
    status,
    text: 'Готово.',
    ...(status === 'running' ? {} : { messageId: `m-${nodeKey}` }),
    ...overrides,
  }
}

/** Key a set of rows the way the manager does. */
function rowMap(...rows) {
  return new Map(rows.map(row => [row.nodeKey, row]))
}

/** Presume every row is inside the transcript viewport. */
const visibleAll = () => true

test('a row first seen already settled does not flash', () => {
  assert.deepEqual(finishedVisibly(new Map(), rowMap(replyRow('a', 'settled')), visibleAll), [])
})

test('a running row that settles while visible flashes', () => {
  const previous = new Map([['a', 'running']])
  assert.deepEqual(finishedVisibly(previous, rowMap(replyRow('a', 'settled')), visibleAll), ['a'])
})

test('an interrupted row flashes like a settled one', () => {
  const previous = new Map([['a', 'running']])
  assert.deepEqual(finishedVisibly(previous, rowMap(replyRow('a', 'interrupted')), visibleAll), ['a'])
})

test('a finish outside the viewport does not flash', () => {
  const previous = new Map([['a', 'running']])
  const visible = nodeKey => nodeKey !== 'a'
  assert.deepEqual(finishedVisibly(previous, rowMap(replyRow('a', 'settled')), visible), [])
})

test('a finish without a durable id does not flash', () => {
  const previous = new Map([['a', 'running']])
  const row = replyRow('a', 'settled', { messageId: undefined })
  assert.deepEqual(finishedVisibly(previous, rowMap(row), visibleAll), [])
})

test('a finish without prose does not flash', () => {
  const previous = new Map([['a', 'running']])
  const row = replyRow('a', 'settled', { text: '' })
  assert.deepEqual(finishedVisibly(previous, rowMap(row), visibleAll), [])
})

test('a row that keeps running does not flash', () => {
  const previous = new Map([['a', 'running']])
  assert.deepEqual(finishedVisibly(previous, rowMap(replyRow('a', 'running')), visibleAll), [])
})

test('a departed row and a newly appeared one do not flash', () => {
  const previous = new Map([['gone', 'running']])
  assert.deepEqual(finishedVisibly(previous, rowMap(replyRow('new', 'settled')), visibleAll), [])
})

test('replyStatuses projects every row key', () => {
  const statuses = replyStatuses(rowMap(replyRow('a', 'running'), replyRow('b', 'settled')))
  assert.deepEqual([...statuses], [['a', 'running'], ['b', 'settled']])
})

test('the flash window stays at two seconds', () => {
  assert.equal(OVERLAY_FLASH_MS, 2_000)
})
