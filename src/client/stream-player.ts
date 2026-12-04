/**
 * Progressive playback of a streamed synthesis.
 *
 * The Host forwards raw 16-bit mono PCM while the engine is still working.
 * This player turns that byte stream into ~200 ms WebAudio blocks and puts
 * each block exactly after the previous one on the audio timeline, so the
 * first bytes can be heard without waiting for the end of the synthesis.
 *
 * The class holds no React state: the session publishes its own snapshots and
 * keeps this object as the only owner of an audio context.
 * @module dsh-ru-tts/client/stream-player
 */

/** Target duration of one scheduled block, in milliseconds. */
export const FRAME_MS = 200

/** Lead before the first block, covering start-up jitter. */
const START_LEAD_SEC = 0.05

/** The WebAudio surface the player needs; `AudioContext` satisfies it. */
export interface AudioSink {
  readonly currentTime: number
  readonly destination: AudioNode
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer
  createBufferSource(): AudioBufferSourceNode
  resume(): Promise<void>
  suspend(): Promise<void>
  close(): Promise<void>
}

/** Injection seam for tests; production creates a browser `AudioContext`. */
export type AudioSinkFactory = () => AudioSink

/** @returns bytes in one full 200 ms block of PCM16 mono at `sampleRate`. */
export function frameBytesFor(sampleRate: number): number {
  return Math.floor(sampleRate * FRAME_MS / 1000) * 2
}

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const joined = new Uint8Array(left.length + right.length)
  joined.set(left, 0)
  joined.set(right, left.length)
  return joined
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => { setTimeout(resolve, ms) })
}

/**
 * Schedule one synthesis' PCM bytes on a gapless WebAudio timeline.
 */
export class StreamPlayer {
  #sink: AudioSink | null = null
  #pending: Uint8Array<ArrayBufferLike> = new Uint8Array(0)
  #sources: AudioBufferSourceNode[] = []
  #nextStart = 0
  #runStart = 0
  #playedBase = 0
  #blockCount = 0
  #paused = false
  #finished = false
  #closed = false

  /**
   * @param sampleRate - output rate from the stream headers.
   * @param sinkFactory - creates the audio context on the first frame.
   */
  constructor(
    private readonly sampleRate: number,
    private readonly sinkFactory: AudioSinkFactory = () => new AudioContext(),
  ) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new RangeError('a stream needs a positive sample rate')
    }
  }

  /** @returns full blocks scheduled so far. */
  get blocks(): number { return this.#blockCount }

  /** @returns bytes held for the next block. */
  get pendingBytes(): number { return this.#pending.length }

  /** @returns seconds played from the beginning of this take. */
  get playedSec(): number {
    if (this.#sink === null || this.#paused) return this.#playedBase
    return this.#playedBase + Math.max(0, this.#sink.currentTime - this.#runStart)
  }

  /**
   * Append transport bytes and schedule every complete block they make.
   * The first bytes are played immediately, even when a frame is shorter
   * than 200 ms; later blocks always have the target duration.
   * @returns the number of blocks scheduled by this call.
   */
  push(bytes: Uint8Array): number {
    if (this.#closed || this.#finished || bytes.length === 0) return 0
    const joined = concat(this.#pending, bytes)
    const size = frameBytesFor(this.sampleRate)
    let offset = 0
    let count = 0
    if (this.#blockCount === 0 && joined.length >= 2) {
      const usable = joined.length - joined.length % 2
      const first = Math.min(size, usable)
      this.#schedule(joined.subarray(0, first))
      offset = first
      count += 1
    }
    while (joined.length - offset >= size) {
      this.#schedule(joined.subarray(offset, offset + size))
      offset += size
      count += 1
    }
    this.#pending = joined.subarray(offset)
    return count
  }

  /**
   * Mark the byte stream complete, playing a short tail if one remains.
   * @returns the number of blocks scheduled by this call.
   */
  finish(): number {
    if (this.#closed || this.#finished) return 0
    this.#finished = true
    const usable = this.#pending.length - this.#pending.length % 2
    const tail = this.#pending.subarray(0, usable)
    this.#pending = new Uint8Array(0)
    if (usable < 2) return 0
    this.#schedule(tail)
    return 1
  }

  /** Freeze the timeline; already scheduled blocks wait for a resume. */
  pause(): void {
    if (this.#closed || this.#paused || this.#sink === null) return
    this.#playedBase = this.playedSec
    this.#paused = true
    void this.#sink.suspend()
  }

  /** Continue a paused timeline from the same position. */
  resume(): void {
    if (this.#closed || !this.#paused || this.#sink === null) return
    this.#paused = false
    this.#runStart = this.#sink.currentTime
    void this.#sink.resume()
  }

  /** Resolve once every scheduled block has ended. */
  async drained(): Promise<void> {
    while (!this.#closed && this.#sources.length > 0) await delay(25)
  }

  /** Stop all audio and release the context. */
  close(): void {
    if (this.#closed) return
    this.#closed = true
    for (const source of this.#sources) {
      try {
        source.stop()
      } catch {
        // The block already ended; nothing left to stop.
      }
    }
    this.#sources = []
    void this.#sink?.close().catch(() => undefined)
    this.#sink = null
  }

  /** @returns the audio context, created on the first block or when primed. */
  #ensureSink(): AudioSink {
    if (this.#sink !== null) return this.#sink
    const sink = this.sinkFactory()
    this.#sink = sink
    this.#runStart = sink.currentTime
    // A context created without a gesture stays suspended; resuming here and
    // again from the caller's click keeps the first frame audible.
    void sink.resume().catch(() => undefined)
    return sink
  }

  /** Decode and schedule one PCM16 block right after the previous one. */
  #schedule(bytes: Uint8Array): void {
    const sink = this.#ensureSink()
    const samples = bytes.length / 2
    const buffer = sink.createBuffer(1, samples, this.sampleRate)
    const channel = new Float32Array(samples)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    for (let at = 0; at < samples; at += 1) {
      channel[at] = view.getInt16(at * 2, true) / 0x8000
    }
    buffer.copyToChannel(channel, 0)
    const source = sink.createBufferSource()
    source.buffer = buffer
    source.connect(sink.destination)
    // Priming may happen well before the first frame; never schedule a block
    // in the past, which would overlap it with the previous one.
    const startAt = Math.max(
      this.#nextStart,
      sink.currentTime + (this.#blockCount === 0 ? START_LEAD_SEC : 0),
    )
    source.start(startAt)
    this.#nextStart = startAt + samples / this.sampleRate
    this.#blockCount += 1
    this.#sources.push(source)
    source.onended = () => {
      this.#sources = this.#sources.filter(candidate => candidate !== source)
    }
  }
}
