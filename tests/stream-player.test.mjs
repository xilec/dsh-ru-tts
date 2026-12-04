import assert from 'node:assert/strict'
import test from 'node:test'
import { frameBytesFor, FRAME_MS, StreamPlayer } from '../lib/node/client/stream-player.js'

class FakeBuffer {
  constructor(channels, length, sampleRate) {
    this.channels = channels
    this.length = length
    this.sampleRate = sampleRate
    this.duration = length / sampleRate
    this.channel = null
  }

  copyToChannel(data, channel) {
    assert.equal(channel, 0)
    this.channel = Float32Array.from(data)
  }
}

class FakeSource {
  constructor(sink) {
    this.sink = sink
    this.startAt = null
    this.buffer = null
    this.onended = null
    this.stopped = false
  }

  connect(destination) { this.destination = destination }
  start(when) { this.startAt = when; this.sink.sources.push(this) }
  stop() { this.stopped = true }
}

class FakeSink {
  constructor() {
    this.currentTime = 0
    this.destination = { id: 'output' }
    this.buffers = []
    this.sources = []
    this.suspended = false
    this.resumeCalls = 0
    this.closed = false
  }

  createBuffer(channels, length, sampleRate) {
    const buffer = new FakeBuffer(channels, length, sampleRate)
    this.buffers.push(buffer)
    return buffer
  }

  createBufferSource() { return new FakeSource(this) }
  async resume() { this.resumeCalls += 1; this.suspended = false }
  async suspend() { this.suspended = true }
  async close() { this.closed = true }

  advance(seconds) {
    if (this.suspended) return
    this.currentTime += seconds
    for (const source of [...this.sources]) {
      if (source.startAt + source.buffer.duration <= this.currentTime) {
        this.sources = this.sources.filter(candidate => candidate !== source)
        source.onended?.()
      }
    }
  }
}

/** PCM16 bytes with a distinct value in every sample. */
function pcm(count) {
  const bytes = Buffer.alloc(count * 2)
  for (let at = 0; at < count; at += 1) bytes.writeInt16LE(at % 10000, at * 2)
  return new Uint8Array(bytes)
}

test('full frames have the target duration and land gaplessly', () => {
  const sink = new FakeSink()
  const player = new StreamPlayer(44100, () => sink)
  const size = frameBytesFor(44100)
  assert.equal(FRAME_MS, 200)
  assert.equal(size, 17640)
  assert.equal(player.push(pcm(8820 * 2)), 2)
  assert.equal(player.blocks, 2)
  assert.deepEqual(sink.buffers.map(buffer => [buffer.length, buffer.duration]), [
    [8820, 0.2], [8820, 0.2],
  ])
  assert.deepEqual(sink.sources.map(source => source.startAt), [0.05, 0.25])
  assert.equal(sink.resumeCalls, 1)
  assert.ok(sink.sources.every(source => source.destination === sink.destination))
})

test('odd transport boundaries keep every sample in order', () => {
  const sink = new FakeSink()
  const player = new StreamPlayer(44100, () => sink)
  const size = frameBytesFor(44100)
  const stream = pcm(8820 * 2)
  assert.equal(player.push(stream.subarray(0, size - 1)), 1)
  assert.equal(player.pendingBytes, 1)
  assert.equal(player.push(stream.subarray(size - 1)), 1)
  assert.equal(player.blocks, 2)
  assert.equal(player.finish(), 1)
  const joined = [...sink.buffers[0].channel, ...sink.buffers[1].channel, ...sink.buffers[2].channel]
  assert.equal(joined.length, 8820 * 2)
  assert.ok(joined.every((value, index) => Math.abs(value - (index % 10000) / 0x8000) < 1e-6))
})

test('the first bytes start immediately and a short tail is played at finish', () => {
  const sink = new FakeSink()
  const player = new StreamPlayer(44100, () => sink)
  assert.equal(player.push(pcm(50)), 1)
  assert.equal(sink.buffers[0].length, 50)
  assert.equal(sink.sources[0].startAt, 0.05)
  assert.equal(player.finish(), 0)
  assert.equal(player.finish(), 0)
  assert.equal(player.push(pcm(10)), 0)
})

test('pause freezes the timeline and resume continues it', () => {
  const sink = new FakeSink()
  const player = new StreamPlayer(44100, () => sink)
  player.push(pcm(8820))
  sink.advance(0.1)
  const atPause = player.playedSec
  player.pause()
  sink.advance(1)
  assert.equal(player.playedSec, atPause)
  player.resume()
  sink.advance(0.05)
  assert.ok(Math.abs(player.playedSec - atPause - 0.05) < 1e-6)
})

test('drained resolves when the scheduled audio has ended', async () => {
  const sink = new FakeSink()
  const player = new StreamPlayer(44100, () => sink)
  player.push(pcm(8820))
  player.finish()
  let drained = false
  const waiting = player.drained().then(() => { drained = true })
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(drained, false)
  sink.advance(0.3)
  await waiting
  assert.equal(drained, true)
  assert.equal(sink.sources.length, 0)
  player.close()
  assert.equal(sink.closed, true)
})
test('a late first frame is not scheduled in the past', () => {
  const sink = new FakeSink()
  const player = new StreamPlayer(44100, () => sink)
  sink.advance(1.2)
  const size = frameBytesFor(44100)
  player.push(pcm(size))
  player.push(pcm(size))
  assert.equal(sink.resumeCalls, 1)
  const [first, second] = sink.sources.map(source => source.startAt)
  assert.ok(first >= 1.25, 'the first block starts at or after the lead time')
  assert.equal(second, first + 0.2, 'later blocks stay gapless')
  player.close()
  assert.equal(sink.closed, true)
})
