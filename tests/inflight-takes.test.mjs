/**
 * In-flight joins: one shared result per key, subscriber-counted cancellation
 * and a clean table after failures. No synthesis engine is involved.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { InFlightTakes } from '../lib/node/inflight-takes.js'

/** A gate the test opens when it wants the shared work to finish. */
function gated() {
  let resolve
  let reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

test('identical keys share one result and one start', async () => {
  const takes = new InFlightTakes()
  const gate = gated()
  let starts = 0
  const first = takes.join('key', () => { starts += 1; return gate.promise })
  const second = takes.join('key', () => { starts += 1; return Promise.resolve('wrong') })
  assert.equal(starts, 1)
  assert.equal(first.leader, true)
  assert.equal(second.leader, false)
  assert.equal(first.signal, second.signal)
  gate.resolve('take')
  assert.equal(await first.value, 'take')
  assert.equal(await second.value, 'take')

  first.release()
  second.release()
  assert.equal(takes.size, 0)
})

test('different keys keep independent work', async () => {
  const takes = new InFlightTakes()
  const a = takes.join('a', async () => 'a-take')
  const b = takes.join('b', async () => 'b-take')
  assert.equal(a.leader, true)
  assert.equal(b.leader, true)
  assert.notEqual(a.signal, b.signal)
  assert.equal(await a.value, 'a-take')
  assert.equal(await b.value, 'b-take')
  a.release()
  b.release()
  assert.equal(takes.size, 0)
})

test('one leaving subscriber does not cancel the shared work', async () => {
  const takes = new InFlightTakes()
  const gate = gated()
  const first = takes.join('key', () => gate.promise)
  const second = takes.join('key', () => Promise.reject(new Error('unexpected')))
  first.release()
  assert.equal(first.signal.aborted, false)
  assert.equal(takes.size, 1)
  gate.resolve('done')
  assert.equal(await second.value, 'done')
  second.release()
  assert.equal(takes.size, 0)
})

test('the last release cancels the work and drops the key', async () => {
  const takes = new InFlightTakes()
  const gate = gated()
  const first = takes.join('key', () => gate.promise)
  const second = takes.join('key', () => gate.promise)
  first.release()
  assert.equal(first.signal.aborted, false)
  second.release()
  assert.equal(second.signal.aborted, true)
  assert.equal(takes.size, 0)
  gate.resolve('late')
  assert.equal(await first.value, 'late')
})

test('a failure removes the entry so the next caller starts fresh', async () => {
  const takes = new InFlightTakes()
  const failed = takes.join('key', async () => { throw new Error('boom') })
  await assert.rejects(failed.value, /boom/)
  failed.release()
  assert.equal(takes.size, 0)

  let starts = 0
  const retry = takes.join('key', async () => { starts += 1; return 'ok' })
  assert.equal(starts, 1)
  assert.equal(retry.leader, true)
  assert.equal(await retry.value, 'ok')
  retry.release()
})

test('a late subscriber after settlement gets the finished take', async () => {
  const takes = new InFlightTakes()
  const first = takes.join('key', async () => 'full')
  assert.equal(await first.value, 'full')
  const late = takes.join('key', async () => { throw new Error('must not start') })
  assert.equal(late.leader, false)
  assert.equal(await late.value, 'full')
  first.release()
  late.release()
  assert.equal(takes.size, 0)
})

test('release is idempotent even when a subscriber leaves after failure', async () => {
  const takes = new InFlightTakes()
  const shared = takes.join('key', async () => { throw new Error('nope') })
  await assert.rejects(shared.value, /nope/)
  shared.release()
  shared.release()
  assert.equal(takes.size, 0)
})


test('subscribe joins only work that already runs', async () => {
  const takes = new InFlightTakes()
  assert.equal(takes.subscribe('key'), null, 'nothing starts for a missing key')

  const gate = gated()
  let starts = 0
  const leader = takes.join('key', () => { starts += 1; return gate.promise })
  const follower = takes.subscribe('key')
  assert.notEqual(follower, null)
  assert.equal(follower?.leader, false)
  assert.equal(follower?.signal, leader.signal)
  assert.equal(starts, 1)

  gate.resolve('take')
  assert.equal(await follower?.value, 'take')
  leader.release()
  assert.equal(takes.size, 1, 'the follower still holds the key')
  follower?.release()
  assert.equal(takes.size, 0)
})
test('the leader publishes progress and a late listener gets the latest value', async () => {
  const takes = new InFlightTakes()
  const gate = gated()
  let publish = () => {}
  const leader = takes.join('key', (signal, push) => {
    publish = push
    return gate.promise
  })
  const early = []
  const stopEarly = leader.onProgress(value => { early.push(value) })
  publish({ words: 1 })
  assert.deepEqual(early, [{ words: 1 }])

  const late = []
  const follower = takes.subscribe('key')
  assert.notEqual(follower, null)
  const stopLate = follower.onProgress(value => { late.push(value) })
  assert.deepEqual(late, [{ words: 1 }], 'a late listener replays the latest progress')
  publish({ words: 2 })
  assert.deepEqual(early, [{ words: 1 }, { words: 2 }])
  assert.deepEqual(late, [{ words: 1 }, { words: 2 }])

  stopEarly()
  publish({ words: 3 })
  assert.deepEqual(early, [{ words: 1 }, { words: 2 }], 'unsubscribed listeners stop receiving')
  stopLate()
  stopLate()
  gate.resolve('take')
  assert.equal(await leader.value, 'take')
  follower.release()
  leader.release()
  assert.equal(takes.size, 0)
})

test('a failing listener does not break the shared work', async () => {
  const takes = new InFlightTakes()
  let publish = () => {}
  const leader = takes.join('key', (signal, push) => {
    publish = push
    return Promise.resolve('ok')
  })
  const seen = []
  leader.onProgress(() => { throw new Error('broken listener') })
  leader.onProgress(value => { seen.push(value) })
  publish('first')
  publish('second')
  assert.deepEqual(seen, ['first', 'second'])
  assert.equal(await leader.value, 'ok')
  leader.release()
})

test('listeners are dropped when the entry is released', async () => {
  const takes = new InFlightTakes()
  const gate = gated()
  let publish = () => {}
  const leader = takes.join('key', (signal, push) => {
    publish = push
    return gate.promise
  })
  const seen = []
  leader.onProgress(value => { seen.push(value) })
  publish(1)
  leader.release()
  publish(2)
  assert.deepEqual(seen, [1], 'a released entry no longer notifies its listeners')
  gate.resolve('done')
})
