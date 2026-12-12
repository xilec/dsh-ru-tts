/**
 * One document take: the file being read, its spoken text and one player.
 *
 * The corner control and the player card read the same external store, so the
 * audio survives a preview re-render, a tab switch or an unmounted control.
 * A take claims the page's playback slot, which pauses an assistant take and is
 * paused by one, and the player card closes it when the page is left.
 * @module dsh-ru-tts/client/document-speech
 */

import type { SpeechTextFormat, TtsErrorCode } from '../settings.ts'
import { TtsClientError } from './api.ts'
import { documentFormat, documentTitle, sameDocumentPath } from './document-config.ts'
import { readDocumentVoice, writeDocumentVoice } from './document-prefs.ts'
import { DocumentError, readDocumentText } from './document-text.ts'
import type { DocumentText, WorkspaceFilesFace } from './document-text.ts'
import { claimPlayback, releasePlayback } from './playback.ts'
import { readPlayerPrefs } from './player-prefs.ts'
import { SpeechPlayer } from './speech-player.ts'
import type { SpeechPlayerOptions, SpeechPlayerState } from './speech-player.ts'

/** The document a take belongs to. */
export interface DocumentIdentity {
  readonly sessionId: string
  /** The path as the starting surface knew it; absolute from the preview. */
  readonly path: string
  readonly title: string
}

/** Why a take carries no audio. */
export interface DocumentFailure {
  readonly code: TtsErrorCode | 'generic' | 'empty' | 'unreadable'
  readonly message: string
}

/** Everything the corner control and the player card render. */
export interface DocumentSpeechState {
  readonly document: DocumentIdentity | null
  /** The text sent to the engine; null while it is still being read. */
  readonly text: string | null
  /** How the text is declared to the engine. */
  readonly format: SpeechTextFormat
  /** Whether the take speaks a selection instead of the whole file. */
  readonly selection: boolean
  /** Whether the file was longer than the document budget. */
  readonly truncated: boolean
  /** Whether the document text is still being read. */
  readonly preparing: boolean
  readonly player: SpeechPlayerState | null
  /** Rate the current and the next player run at. */
  readonly rate: number
  readonly volume: number
  readonly muted: boolean
  /** Remembered voice; null asks the engine for its own default. */
  readonly voice: string | null
  readonly failure: DocumentFailure | null
}

/** What one take is started from. */
export interface StartDocumentRequest {
  readonly sessionId: string
  readonly path: string
  /** Title override; the file name when omitted. */
  readonly title?: string | undefined
  /** Selected text to speak instead of the file. */
  readonly selection?: string | null | undefined
}

/**
 * Whether a take is still producing audio.
 *
 * A stopped take keeps the card and its document as the surface it stopped on,
 * so naming a document is not the same as reading it.
 * @param state - the document take.
 * @returns whether the card is preparing, loading or playing.
 */
export function documentTakeRunning(state: DocumentSpeechState): boolean {
  if (state.preparing) return true
  const status = state.player?.status
  return status === 'loading' || status === 'playing' || status === 'paused'
}

/** Reads one document's whole text; production wires the workspace face. */
export type DocumentTextReader = (sessionId: string, path: string, signal: AbortSignal) => Promise<DocumentText>

/**
 * Read one document through a files face, or reject when the face is absent.
 * @param files - the Session's workspace files face, or undefined on a runtime without it.
 * @returns the document's text.
 */
export function workspaceReader(files: WorkspaceFilesFace | undefined): DocumentTextReader {
  if (files === undefined) {
    return () => Promise.reject(new DocumentError('the workspace files face is not mounted'))
  }
  return (sessionId, path, signal) => readDocumentText(files, sessionId, path, signal)
}

/** @returns the failure a thrown error carries. */
function failureOf(error: unknown): DocumentFailure {
  if (error instanceof DocumentError) return { code: 'unreadable', message: error.message }
  if (error instanceof TtsClientError) return { code: error.code, message: error.message }
  return { code: 'generic', message: error instanceof Error ? error.message : String(error) }
}

/** The one document store used by the browser half. */
export class DocumentSpeechStore {
  private state: DocumentSpeechState
  private readonly listeners = new Set<() => void>()
  private player: SpeechPlayer | null = null
  private claim: (() => void) | null = null
  private controller: AbortController | null = null
  private generation = 0

  private readText: DocumentTextReader

  /**
   * @param createPlayer - player factory, replaceable in tests.
   * @param readText - whole-file reader, replaceable in tests and mounted late.
   * @param voicePreference - remembered voice access, replaceable in tests.
   */
  constructor(
    private readonly createPlayer: (options: SpeechPlayerOptions) => SpeechPlayer = options => new SpeechPlayer(options),
    readText: DocumentTextReader = workspaceReader(undefined),
    private readonly voicePreference: {
      readonly read: () => string | null
      readonly write: (voice: string | null) => void
    } = { read: readDocumentVoice, write: writeDocumentVoice },
  ) {
    this.readText = readText
    const prefs = readPlayerPrefs()
    this.state = {
      document: null, text: null, truncated: false, format: 'text', selection: false, preparing: false,
      player: null, rate: prefs.rate, volume: prefs.volume, muted: false,
      voice: voicePreference.read(), failure: null,
    }
  }

  /**
   * Replace the whole-file reader once the Session's workspace face is mounted.
   * @param read - the reader every later take uses.
   */
  useReader(read: DocumentTextReader): void {
    this.readText = read
  }

  /** React external-store subscription. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** React external-store snapshot. */
  getState = (): DocumentSpeechState => this.state

  /** @returns true while one document owns the take. */
  isActive(sessionId: string, path: string): boolean {
    const document = this.state.document
    return document !== null
      && document.sessionId === sessionId
      && sameDocumentPath(document.path, path)
      && documentTakeRunning(this.state)
  }

  /**
   * Start a take for one document, replacing any other take.
   *
   * The text is a selection when the caller captured one, otherwise the whole
   * file read through the workspace face.
   * @param request - the document and its optional selection.
   */
  async start(request: StartDocumentRequest): Promise<void> {
    const generation = ++this.generation
    this.stopPlayer()
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    const selection = request.selection ?? null
    this.state = {
      ...this.state,
      document: {
        sessionId: request.sessionId,
        path: request.path,
        title: request.title ?? documentTitle(request.path),
      },
      text: null,
      format: selection === null ? documentFormat(request.path) : 'text',
      selection: selection !== null,
      preparing: true,
      player: null,
      failure: null,
    }
    this.emit()
    let read: DocumentText
    try {
      read = selection === null
        ? await this.readText(request.sessionId, request.path, controller.signal)
        : { text: selection, truncated: false }
    } catch (error) {
      if (generation !== this.generation) return
      this.state = { ...this.state, preparing: false, failure: failureOf(error) }
      this.emit()
      return
    }
    if (generation !== this.generation) return
    if (read.text.trim() === '') {
      this.state = { ...this.state, preparing: false, failure: { code: 'empty', message: 'the document has no speakable text' } }
      this.emit()
      return
    }
    this.state = { ...this.state, text: read.text, truncated: read.truncated, preparing: false }
    this.playText()
    this.emit()
  }

  /** Stop the audio, keeping the document and its text ready for replay. */
  stop(): void {
    this.generation += 1
    this.controller?.abort()
    this.controller = null
    this.stopPlayer()
    this.state = { ...this.state, preparing: false, player: null }
    this.emit()
  }

  /** Stop the audio and forget the document. */
  close(): void {
    this.stop()
    this.state = { ...this.state, document: null, text: null, truncated: false, selection: false, failure: null }
    this.emit()
  }

  /** Play the current document, restarting it after a stop or a failure. */
  play(): void {
    if (this.state.text === null) return
    if (this.player !== null && this.state.player?.status !== 'error') {
      this.claimSlot()
      this.player.resume()
      return
    }
    this.stopPlayer()
    this.state = { ...this.state, failure: null }
    this.playText()
    this.emit()
  }

  /** Pause the current take. */
  pause(): void {
    this.player?.pause()
  }

  /** Toggle play and pause. */
  toggle(): void {
    if (this.state.player?.playing === true) this.pause()
    else this.play()
  }

  /** @param seconds - target inside the received audio. */
  seek(seconds: number): void {
    this.player?.seek(seconds)
  }

  /** @param rate - shared playback speed the next player starts at. */
  setRate(rate: number): void {
    if (rate === this.state.rate) return
    this.state = { ...this.state, rate }
    this.player?.setRate(rate)
    this.emit()
  }

  /** @param volume - shared gain the next player starts at. */
  setVolume(volume: number): void {
    if (volume === this.state.volume) return
    this.state = { ...this.state, volume }
    this.player?.setVolume(volume)
    this.emit()
  }

  /** @param muted - whether document audio is muted. */
  setMuted(muted: boolean): void {
    if (muted === this.state.muted) return
    this.state = { ...this.state, muted }
    this.player?.setMuted(muted)
    this.emit()
  }

  /** Toggle mute without changing the volume. */
  toggleMuted(): void { this.setMuted(!this.state.muted) }

  /**
   * Remember a voice and restart the current text with it.
   *
   * One request synthesizes one text, so there is no cheap position to resume
   * from: the take restarts from the beginning of the same spoken text.
   * @param voice - voice id, or null for the engine's default.
   */
  setVoice(voice: string | null): void {
    if (voice === this.state.voice) return
    // A stopped take keeps its text as the surface it stopped on; the voice is
    // remembered for the next start instead of starting one.
    const running = documentTakeRunning(this.state)
    // A paused take stays paused across the restart: changing the voice is not a
    // request to resume.
    const paused = this.state.player?.status === 'paused'
    this.state = { ...this.state, voice }
    this.voicePreference.write(voice)
    if (running && this.state.text !== null) {
      this.stopPlayer()
      this.state = { ...this.state, player: null, failure: null }
      this.playText()
      if (paused) this.player?.pause()
    }
    this.emit()
  }


  /** Create one player for the current text and start it. */
  private playText(): void {
    const text = this.state.text
    if (text === null) return
    const player = this.createPlayer({
      rate: this.state.rate,
      volume: this.state.volume,
      muted: this.state.muted,
      onChange: next => { this.onPlayerChange(player, next) },
    })
    this.player = player
    this.claim = (): void => { player.pause() }
    claimPlayback(this.claim)
    const voice = this.state.voice
    this.state = { ...this.state, player: player.snapshot() }
    void player.start({
      text,
      format: this.state.format,
      budget: 'document',
      ...(voice === null ? {} : { voice }),
    }).catch(() => undefined)
  }

  /** Claim the page's playback slot for the current player. */
  private claimSlot(): void {
    if (this.claim !== null) claimPlayback(this.claim)
  }

  /** Close the player and release its playback slot. */
  private stopPlayer(): void {
    if (this.player !== null) {
      this.player.close()
      this.player = null
    }
    if (this.claim !== null) {
      releasePlayback(this.claim)
      this.claim = null
    }
  }

  /** @param player - the player that reported. @param next - its new snapshot. */
  private onPlayerChange(player: SpeechPlayer, next: SpeechPlayerState): void {
    if (this.player !== player) return
    this.state = next.status === 'error'
      ? { ...this.state, player: next, failure: { code: next.errorCode ?? 'generic', message: next.error ?? '' } }
      : { ...this.state, player: next }
    this.emit()
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

/** The one document take of the page. */
export const documentSpeech = new DocumentSpeechStore()
