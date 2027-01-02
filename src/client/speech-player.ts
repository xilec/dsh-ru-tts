/**
 * MediaSource-backed player for one Opus/WebM speech take.
 *
 * The Host sends one growing WebM file. The browser appends its chunks to a
 * `SourceBuffer`, so the native media element decodes Opus and its
 * `playbackRate` time-stretches without changing the voice pitch. The same
 * element remains seekable after the response ends and its duration is final.
 * @module dsh-ru-tts/client/speech-player
 */

import type { TtsErrorCode } from '../settings.ts'
import { openOpusSpeech, TtsClientError } from './api.ts'
import type { TtsSynthesizeRequest } from '../settings.ts'
import { clampRate, clampVolume } from './player-prefs.ts'
import type { TakeTimings } from '../word-timings.ts'

/** Media type the Host's encoder produces. */
export const OPUS_MIME = 'audio/webm; codecs=opus'

/** Lifecycle of one take. */
export type SpeechPlayerStatus = 'loading' | 'playing' | 'paused' | 'ended' | 'error'

/** Immutable view of one player, suitable for React. */
export interface SpeechPlayerState {
  status: SpeechPlayerStatus
  playing: boolean
  ended: boolean
  currentTime: number
  /** Expected total while live, final media duration afterwards. */
  duration: number
  /** Audio received by the browser, including the part already played. */
  buffered: number
  buffering: boolean
  error: string | null
  errorCode: TtsErrorCode | 'generic' | null
}

/** Options for one player. */
export interface SpeechPlayerOptions {
  onChange: (state: SpeechPlayerState) => void
  rate?: number | undefined
  volume?: number | undefined
  muted?: boolean | undefined
  /** Test seams; production uses the browser's media stack. */
  createAudio?: (() => HTMLAudioElement) | undefined
  createMediaSource?: (() => MediaSource) | undefined
  /** Test seam: load the take's word timings; omitted disables highlighting. */
  loadTimings?: ((
    request: TtsSynthesizeRequest,
    onTimings?: (timings: TakeTimings) => void,
  ) => Promise<TakeTimings | null>) | undefined
  /** Called for every timings update, and once with null when there are none. */
  onTimings?: ((timings: TakeTimings | null) => void) | undefined
}

/**
 * Clamp a seek request to audio that exists.
 * @param requested - target in seconds.
 * @param buffered - buffered end while the take is live.
 * @param duration - final duration after the stream ends, or null while live.
 * @returns a target inside the playable audio.
 */
export function clampSeek(requested: number, buffered: number, duration: number | null): number {
  const available = duration ?? buffered
  if (!Number.isFinite(requested) || !Number.isFinite(available) || available <= 0) return 0
  return Math.min(Math.max(0, requested), Math.max(0, available - 0.05))
}

/** Rough length used only while the track is still growing. */
export function estimateSpeechDuration(text: string): number {
  const chars = text.trim().length
  if (chars === 0) return 0
  // Twelve characters per second is a conservative speaking-rate estimate.
  return Math.max(2, Math.round((chars / 12) * 10) / 10)
}

/** Build a snapshot from a media element and the player's known extents. */
function stateOf(
  audio: HTMLAudioElement,
  status: SpeechPlayerStatus,
  buffered: number,
  liveDuration: number,
  finalDuration: number | null,
  error: string | null,
  errorCode: TtsErrorCode | 'generic' | null,
): SpeechPlayerState {
  const duration = finalDuration ?? Math.max(buffered, liveDuration)
  return {
    status,
    playing: !audio.paused && !audio.ended && status !== 'error',
    ended: status === 'ended',
    currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
    duration: Math.max(0, duration),
    buffered: Math.max(0, buffered),
    buffering: status === 'playing' && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
    error,
    errorCode,
  }
}

/** One MSE-backed take; the session owns at most a handful of these. */
export class SpeechPlayer {
  private readonly audio: HTMLAudioElement
  private readonly options: SpeechPlayerOptions
  private readonly abort = new AbortController()
  private objectUrl: string | null = null
  private mediaSource: MediaSource | null = null
  private sourceBuffer: SourceBuffer | null = null
  private buffered = 0
  private expected = 0
  private finalDuration: number | null = null
  private status: SpeechPlayerStatus = 'loading'
  // A media element resets playbackRate when a new source is loaded, so the
  // requested rate has to survive source attachment and be re-applied.
  private rate = 1
  private error: string | null = null
  private errorCode: TtsErrorCode | 'generic' | null = null
  private playIntent = true
  private started = false
  private complete = false
  private closed = false

  /** @param options - state sink, initial preferences and test factories. */
  constructor(options: SpeechPlayerOptions) {
    this.options = options
    this.audio = (options.createAudio ?? (() => new Audio()))()
    this.audio.volume = clampVolume(options.volume ?? 1)
    this.audio.muted = options.muted === true
    this.setRate(options.rate ?? 1)
    // Explicitly ask the element to keep the pitch when time-stretching.
    const pitch = this.audio as HTMLAudioElement & {
      preservesPitch?: boolean
      mozPreservesPitch?: boolean
      webkitPreservesPitch?: boolean
    }
    pitch.preservesPitch = true
    pitch.mozPreservesPitch = true
    pitch.webkitPreservesPitch = true
    this.audio.addEventListener('timeupdate', () => { this.refresh() })
    this.audio.addEventListener('progress', () => { this.refresh() })
    this.audio.addEventListener('waiting', () => { this.refresh() })
    this.audio.addEventListener('seeked', () => { this.refresh() })
    this.audio.addEventListener('playing', () => {
      if (this.status !== 'error') this.status = 'playing'
      this.refresh()
    })
    this.audio.addEventListener('pause', () => {
      if (this.status !== 'ended' && this.status !== 'error') this.status = 'paused'
      this.refresh()
    })
    this.audio.addEventListener('ended', () => {
      this.status = 'ended'
      this.refresh()
    })
    this.audio.addEventListener('error', () => {
      this.fail('the browser could not decode the speech stream', 'engine-failed')
    })
  }

  /** @returns the current immutable view. */
  snapshot(): SpeechPlayerState {
    return stateOf(this.audio, this.status, this.buffered, this.expected, this.finalDuration, this.error, this.errorCode)
  }

  /** @returns whether the response ended and the element has a final duration. */
  get finished(): boolean { return this.complete && !this.closed }

  /**
   * Synthesize one answer and append the encoded bytes as they arrive.
   * @param request - text and optional voice override.
   * @returns when the stream and playback have been set up, not when it ends.
   */
  async start(request: TtsSynthesizeRequest): Promise<void> {
    if (this.started) return
    this.started = true
    try {
      this.expected = estimateSpeechDuration(request.text)
      await this.openSourceBuffer()
      if (this.closed) return
      const speech = await openOpusSpeech(request, { signal: this.abort.signal })
      void this.fetchTimings(request)
      const reader = speech.chunks.getReader()
      for (;;) {
        const next = await reader.read()
        if (next.done) break
        if (this.closed) return
        if (next.value !== undefined && next.value.length > 0) await this.append(next.value)
      }
      await this.finishStream()
    } catch (error) {
      if (this.closed || (error instanceof DOMException && error.name === 'AbortError')) return
      const code = error instanceof TtsClientError ? error.code : 'generic'
      this.fail(error instanceof Error ? error.message : String(error), code)
    }
  }

  /**
   * Play a finished WAV when the browser cannot use a media source at all.
   * @param blob - complete audio from the one-shot route.
   */
  async playBlob(blob: Blob): Promise<void> {
    if (this.started && this.status !== 'error') return
    this.started = true
    this.status = 'loading'
    this.error = null
    this.errorCode = null
    try {



      this.objectUrl = URL.createObjectURL(blob)
      this.audio.src = this.objectUrl
      this.applyRate()
      await new Promise<void>((resolve) => {
        const onMeta = (): void => {
          this.audio.removeEventListener('loadedmetadata', onMeta)
          resolve()
        }
        this.audio.addEventListener('loadedmetadata', onMeta)
        this.audio.load()
        // A browser that never fires metadata still gets a usable player.
        setTimeout(resolve, 3000)
      })
      this.finalDuration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0
      this.buffered = this.finalDuration
      this.expected = this.finalDuration
      this.complete = true
      void this.playElement()
      this.refresh()
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error), 'generic')
    }
  }

  /** Pause without dropping the buffered audio. */
  pause(): void {
    this.playIntent = false
    this.audio.pause()
    // A pause before the element ever played emits no pause event, and "loading"
    // would stay on the card while fully buffered; the intent is paused.
    if (this.status === 'loading') this.status = 'paused'
    this.refresh()
  }

  /** Resume from the current position; a finished take restarts. */
  resume(): void {
    if (this.audio.ended) this.seek(0)
    this.playIntent = true
    void this.playElement()
  }

  /** Toggle play and pause. */
  toggle(): void {
    if (this.audio.paused) this.resume()
    else this.pause()
  }

  /** @param seconds - absolute target, clamped to received audio. */
  seek(seconds: number): void {
    const target = clampSeek(seconds, this.bufferedNow(), this.finalDuration)
    try {
      this.audio.currentTime = target
    } catch {
      // A buffer being torn down cannot seek; keep the previous position.
    }
    if (this.status === 'ended' && target < (this.finalDuration ?? this.buffered)) {
      this.status = 'paused'
    }
    this.refresh()
  }

  /** @param rate - new pitch-preserving playback rate. */
  setRate(rate: number): void {
    this.rate = clampRate(rate)
    this.applyRate()
  }

  /** Re-apply the requested rate after the element loads a new source. */
  private applyRate(): void {
    this.audio.defaultPlaybackRate = this.rate
    this.audio.playbackRate = this.rate
  }

  /** @param volume - new output gain in [0, 1]. */
  setVolume(volume: number): void {
    this.audio.volume = clampVolume(volume)
  }

  /** @param muted - whether output is muted. */
  setMuted(muted: boolean): void {
    this.audio.muted = muted
  }

  /** @returns the media position in seconds; the highlight's only clock. */
  position(): number {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0
  }

  /** Load the take's timings without ever failing the playback it belongs to. */
  private async fetchTimings(request: TtsSynthesizeRequest): Promise<void> {
    const load = this.options.loadTimings
    if (load === undefined) return
    const deliver = (timings: TakeTimings | null): void => {
      if (this.closed) return
      this.options.onTimings?.(timings)
    }
    let timings: TakeTimings | null = null
    let streamed = false
    try {
      timings = await load(request, (update) => {
        streamed = true
        deliver(update)
      })
    } catch {
      timings = null
    }
    // A loader that never reported an update (an old single-shot loader, or a
    // failure) still hands its result over once.
    if (!streamed) deliver(timings)
  }
  /** Cancel the request, stop audio and release all object URLs. */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.abort.abort()
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    if (this.objectUrl !== null) URL.revokeObjectURL(this.objectUrl)
    this.objectUrl = null
    this.mediaSource = null
    this.sourceBuffer = null
  }

  /** Attach an empty media source and wait for its source buffer. */
  private async openSourceBuffer(): Promise<void> {
    if (typeof MediaSource === 'undefined'
        || !MediaSource.isTypeSupported(OPUS_MIME)) {
      throw new TtsClientError('unsupported', 'this browser cannot play Opus in WebM through MediaSource')
    }
    const source = (this.options.createMediaSource ?? (() => new MediaSource()))()
    this.mediaSource = source
    this.objectUrl = URL.createObjectURL(source)
    this.audio.src = this.objectUrl
    this.applyRate()
    if (source.readyState !== 'open') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup()
          reject(new TtsClientError('generic', 'the media source did not open in time'))
        }, 15_000)
        const cleanup = (): void => {
          clearTimeout(timer)
          source.removeEventListener('sourceopen', onOpen)
          source.removeEventListener('sourceclose', onClose)
        }
        const onOpen = (): void => { cleanup(); resolve() }
        const onClose = (): void => {
          cleanup()
          reject(new TtsClientError('generic', 'the media source closed before it opened'))
        }
        source.addEventListener('sourceopen', onOpen)
        source.addEventListener('sourceclose', onClose)
      })
    }
    if (this.closed) throw new TtsClientError('cancelled', 'the player was closed')
    this.sourceBuffer = source.addSourceBuffer(OPUS_MIME)
  }

  /** Append one chunk and wait for the source buffer to accept the next. */
  private async append(chunk: Uint8Array): Promise<void> {
    const buffer = this.sourceBuffer
    if (buffer === null) throw new TtsClientError('generic', 'the media buffer is not ready')
    await new Promise<void>((resolve, reject) => {
      const onEnd = (): void => { buffer.removeEventListener('updateend', onEnd); resolve() }
      const onError = (): void => {
        buffer.removeEventListener('error', onError)
        reject(new TtsClientError('engine-failed', 'the browser rejected a speech audio chunk'))
      }
      buffer.addEventListener('updateend', onEnd, { once: true })
      buffer.addEventListener('error', onError, { once: true })
      try {
        buffer.appendBuffer(chunk as Uint8Array<ArrayBuffer>)
      } catch (error) {
        buffer.removeEventListener('updateend', onEnd)
        buffer.removeEventListener('error', onError)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
    this.buffered = this.bufferedNow()
    this.maybePlay()
    this.refresh()
  }

  /** Mark the stream complete so playback becomes fully seekable. */
  private async finishStream(): Promise<void> {
    this.complete = true
    const source = this.mediaSource
    if (source !== null && source.readyState === 'open') {
      if (this.sourceBuffer?.updating === true) {
        await new Promise<void>((resolve) => {
          this.sourceBuffer?.addEventListener('updateend', () => resolve(), { once: true })
        })
      }
      try {
        source.endOfStream()
      } catch {
        // A closed source (abort) needs no end marker.
      }
    }
    this.buffered = this.bufferedNow()
    const duration = this.audio.duration
    this.finalDuration = Number.isFinite(duration) && duration > 0 ? duration : this.buffered
    if (this.audio.ended) this.status = 'ended'
    this.maybePlay()
    this.refresh()
  }

  /** Play only once the buffer actually holds media data. */
  private maybePlay(): void {
    if (!this.playIntent || this.closed || this.bufferedNow() <= 0) return
    void this.playElement()
  }

  private async playElement(): Promise<void> {
    if (this.closed) return
    try {
      await this.audio.play()
      this.status = 'playing'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        this.playIntent = false
        this.status = 'paused'
      } else if (!(error instanceof DOMException && error.name === 'AbortError') && !this.closed) {
        this.fail(error instanceof Error ? error.message : String(error))
      }
    }
    this.refresh()
  }

  /** @returns the end of the last buffered range, or the last known extent. */
  private bufferedNow(): number {
    const ranges = this.audio.buffered
    if (ranges.length === 0) return this.buffered
    return ranges.end(ranges.length - 1)
  }

  private refresh(): void {
    if (this.closed) return
    if (this.status !== 'error' && this.status !== 'loading') {
      if (this.audio.ended && this.status !== 'paused') this.status = 'ended'
      else if (!this.audio.paused) this.status = 'playing'
      else if (this.status !== 'ended') this.status = 'paused'
    }
    if (this.status !== 'ended') this.buffered = this.bufferedNow()
    this.options.onChange(this.snapshot())
  }

  private fail(message: string, code: TtsErrorCode | 'generic' = 'generic'): void {
    if (this.closed) return
    this.error = message
    this.errorCode = code
    this.status = 'error'
    this.abort.abort()
    this.audio.pause()
    this.options.onChange(this.snapshot())
  }
}
