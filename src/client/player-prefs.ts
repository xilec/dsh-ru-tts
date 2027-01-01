/**
 * Browser-local playback preferences shared by every player on the page.
 *
 * Speed, volume and the current-word highlight are matters of taste, not engine
 * settings: one external store keeps them in step and best-effort `localStorage`
 * keeps them across reloads. A blocked storage only removes persistence, not the
 * controls.
 * @module dsh-ru-tts/client/player-prefs
 */

import { useCallback, useSyncExternalStore } from 'react'

/** Slowest accepted playback rate. */
export const MIN_RATE = 0.2

/** Fastest accepted playback rate. */
export const MAX_RATE = 3

/** Step of the rate control and its wheel adjustment. */
export const RATE_STEP = 0.1

const RATE_KEY = 'ru-tts.rate'
const VOLUME_KEY = 'ru-tts.volume'
const HIGHLIGHT_KEY = 'ru-tts.highlight'

/** Current shared preferences. */
export interface PlayerPrefs {
  rate: number
  volume: number
  /** Whether the current-word highlight is on whenever a take is shown. */
  highlight: boolean
}

/** The media-element knobs every player and the audition share. */
export interface PlaybackPrefsTarget {
  volume: number
  defaultPlaybackRate: number
  playbackRate: number
}

/**
 * Apply the shared speed and gain to one media element.
 *
 * A media element resets `playbackRate` to `defaultPlaybackRate` whenever a
 * source is assigned, so both fields are written together.
 * @param target - a media element, or a test double with the same fields.
 * @param prefs - shared playback preferences.
 */
export function applyPlaybackPrefs(
  target: PlaybackPrefsTarget, prefs: Pick<PlayerPrefs, 'rate' | 'volume'>,
): void {
  const rate = clampRate(prefs.rate)
  target.volume = clampVolume(prefs.volume)
  target.defaultPlaybackRate = rate
  target.playbackRate = rate
}

/** @returns a rate on the 0.1 grid within the accepted range. */
export function clampRate(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.round(Math.min(MAX_RATE, Math.max(MIN_RATE, value)) * 10) / 10
}

/** @returns a gain in [0, 1]. */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(1, Math.max(0, value))
}

/** Step of the volume control and its wheel adjustment. */
export const VOLUME_STEP = 0.05

/** @param value - current setting; @param direction - wheel up (+1) or down (-1). */
export function stepRate(value: number, direction: -1 | 1): number {
  return clampRate(value + direction * RATE_STEP)
}

/** @param value - current gain; @param direction - wheel up (+1) or down (-1). */
export function stepVolume(value: number, direction: -1 | 1): number {
  return clampVolume(Math.round((value + direction * VOLUME_STEP) * 100) / 100)
}

/** The wheel target surface used by `bindWheelAdjust`; a real input satisfies it. */
export interface WheelTarget {
  addEventListener(
    type: 'wheel', listener: (event: WheelEvent) => void, options: { passive: false },
  ): void
  removeEventListener(type: 'wheel', listener: (event: WheelEvent) => void): void
}

/**
 * Wheel adjustment must be a non-passive native listener: React's delegated
 * `wheel` handler is passive, so `preventDefault()` there cannot stop the chat
 * from scrolling under the control the operator is adjusting.
 * @returns a disposer that detaches the exact same listener.
 */
export function bindWheelAdjust(
  target: WheelTarget, onStep: (direction: -1 | 1) => void,
): () => void {
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    onStep(event.deltaY < 0 ? 1 : -1)
  }
  target.addEventListener('wheel', onWheel, { passive: false })
  return () => { target.removeEventListener('wheel', onWheel) }
}

function load(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? value : fallback
  } catch {
    return fallback
  }
}

function save(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Private mode: the controls still work for this session.
  }
}

function loadFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

function saveFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Private mode: the controls still work for this session.
  }
}

let current: PlayerPrefs = {
  rate: clampRate(load(RATE_KEY, 1)),
  volume: clampVolume(load(VOLUME_KEY, 1)),
  highlight: loadFlag(HIGHLIGHT_KEY),
}
const listeners = new Set<() => void>()

/** @param value - requested rate; clamped to the accepted range. */
export function setRate(value: number): void {
  const rate = clampRate(value)
  if (rate === current.rate) return
  current = { ...current, rate }
  save(RATE_KEY, rate)
  for (const listener of listeners) listener()
}

/** @param value - requested volume; clamped to [0, 1]. */
export function setVolume(value: number): void {
  const volume = clampVolume(value)
  if (volume === current.volume) return
  current = { ...current, volume }
  save(VOLUME_KEY, volume)
  for (const listener of listeners) listener()
}

/** @param value - whether the current-word highlight is on for every take. */
export function setHighlightPref(value: boolean): void {
  if (value === current.highlight) return
  current = { ...current, highlight: value }
  saveFlag(HIGHLIGHT_KEY, value)
  for (const listener of listeners) listener()
}

/** @returns the current snapshot (stable identity between changes). */
function snapshot(): PlayerPrefs { return current }

/** @returns the shared preferences without a React subscription. */
export function readPlayerPrefs(): PlayerPrefs { return current }

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Read the shared preferences and their setters from a component. */
export function usePlayerPrefs(): PlayerPrefs & {
  setRate: (value: number) => void
  setVolume: (value: number) => void
  setHighlight: (value: boolean) => void
} {
  const prefs = useSyncExternalStore(subscribe, snapshot, snapshot)
  const changeRate = useCallback((value: number) => { setRate(value) }, [])
  const changeVolume = useCallback((value: number) => { setVolume(value) }, [])
  const changeHighlight = useCallback((value: boolean) => { setHighlightPref(value) }, [])
  return {
    rate: prefs.rate, volume: prefs.volume, highlight: prefs.highlight,
    setRate: changeRate, setVolume: changeVolume, setHighlight: changeHighlight,
  }
}
