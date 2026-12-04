/**
 * Browser-local playback preferences shared by every player on the page.
 *
 * Speed and volume are matters of taste, not engine settings: one external
 * store keeps them in step and best-effort `localStorage` keeps them across
 * reloads. A blocked storage only removes persistence, not the controls.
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

/** Current shared preferences. */
export interface PlayerPrefs {
  rate: number
  volume: number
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

let current: PlayerPrefs = {
  rate: clampRate(load(RATE_KEY, 1)),
  volume: clampVolume(load(VOLUME_KEY, 1)),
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

/** @returns the current snapshot (stable identity between changes). */
function snapshot(): PlayerPrefs { return current }

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Read the shared preferences and their setters from a component. */
export function usePlayerPrefs(): PlayerPrefs & {
  setRate: (value: number) => void
  setVolume: (value: number) => void
} {
  const prefs = useSyncExternalStore(subscribe, snapshot, snapshot)
  const changeRate = useCallback((value: number) => { setRate(value) }, [])
  const changeVolume = useCallback((value: number) => { setVolume(value) }, [])
  return { rate: prefs.rate, volume: prefs.volume, setRate: changeRate, setVolume: changeVolume }
}
