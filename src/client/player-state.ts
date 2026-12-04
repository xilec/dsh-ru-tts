/**
 * State machine of the one active speech player.
 *
 * The browser may have a speak action on every message in the transcript, but
 * only one take can own the audio device. Keeping the lifecycle in a small
 * pure reducer makes that rule testable without an `AudioContext` and gives
 * React a snapshot object whose identity changes only when state changes.
 * @module dsh-ru-tts/client/player-state
 */

/** Lifecycle of the active take. */
export type PlayerPhase =
  | 'idle'
  | 'connecting'
  | 'playing'
  | 'paused'
  | 'ending'
  | 'ended'
  | 'error'

/** One immutable snapshot published to every speak action. */
export interface PlayerState {
  phase: PlayerPhase
  /** Id of the message that owns the active take, or null when idle. */
  takeId: string | null
  /** Number of audio frames scheduled for this take. */
  frames: number
  /** Stable failure code when `phase` is `error`. */
  code: string | null
}

/** Initial, shared snapshot: no take and no audio. */
export const initialPlayerState: PlayerState = {
  phase: 'idle',
  takeId: null,
  frames: 0,
  code: null,
}

/** Events the session can apply to the state. */
export type PlayerEvent =
  | { type: 'start'; takeId: string }
  | { type: 'frame'; takeId: string }
  | { type: 'pause'; takeId: string }
  | { type: 'resume'; takeId: string }
  | { type: 'finish'; takeId: string }
  | { type: 'drained'; takeId: string }
  | { type: 'fail'; takeId: string; code: string }
  | { type: 'stop'; takeId?: string }

/**
 * Apply one event.
 *
 * Only the owner of the active take may change it, so a late frame or error
 * from a cancelled take cannot disturb the new one. Starting a take always
 * replaces whatever was playing; no explicit stop event is needed.
 * @param state - current snapshot.
 * @param event - lifecycle event.
 * @returns the next snapshot, or the very same object when nothing changed.
 */
export function reducePlayerState(state: PlayerState, event: PlayerEvent): PlayerState {
  if (event.type === 'stop') {
    if (event.takeId !== undefined && event.takeId !== state.takeId) return state
    return state.phase === 'idle' ? state : initialPlayerState
  }
  if (event.type === 'start') {
    if (state.phase === 'connecting' && state.takeId === event.takeId) return state
    return { phase: 'connecting', takeId: event.takeId, frames: 0, code: null }
  }
  if (event.takeId !== state.takeId) return state

  switch (event.type) {
    case 'frame':
      if (state.phase === 'connecting') return { ...state, phase: 'playing', frames: 1 }
      if (state.phase === 'playing' || state.phase === 'paused' || state.phase === 'ending') {
        return { ...state, frames: state.frames + 1 }
      }
      return state
    case 'pause':
      return state.phase === 'playing' ? { ...state, phase: 'paused' } : state
    case 'resume':
      return state.phase === 'paused' ? { ...state, phase: 'playing' } : state
    case 'finish':
      return state.phase === 'connecting' || state.phase === 'playing' || state.phase === 'paused'
        ? { ...state, phase: 'ending' }
        : state
    case 'drained':
      return state.phase === 'ending' ? { ...state, phase: 'ended' } : state
    case 'fail':
      return { ...state, phase: 'error', code: event.code }
  }
}
