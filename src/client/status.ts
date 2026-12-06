/**
 * One status mirror shared by the card and every speak entry. A failed read
 * marks the engine unknown; it never claims a cold engine is unusable, and a
 * successful synthesis forces a fresh read because that is what loads it.
 * @module dsh-ru-tts/client/status
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { DEFAULT_VOICE } from '../settings.ts'
import type { TtsStatusView } from '../settings.ts'
import { fetchTtsStatus } from './api.ts'

const store = createSnapshotStore<TtsStatusView>({
  ready: false,
  available: false,
  bundleInstalled: false,
  engine: 'terattsv2-distilled',
  bundlePath: '',
  voices: [],
  voice: DEFAULT_VOICE,
  detail: null,
  cache: { files: 0, bytes: 0 },
})

let inflight: Promise<void> | null = null
let generation = 0

/** The shared status snapshot. */
export function ttsStatusStore(): SnapshotStore<TtsStatusView> {
  return store
}

/** Ensure one read is under way; concurrent callers share the result. */
export function ensureTtsStatus(): Promise<void> {
  if (inflight !== null) return inflight
  const mine = ++generation
  inflight = fetchTtsStatus()
    .then((view) => { if (mine === generation) store.set(view) })
    .catch(() => {
      if (mine === generation) {
        store.set({
          ...store.getSnapshot(), ready: false, available: false,
          detail: 'the engine status could not be read',
        })
      }
    })
    .finally(() => { if (mine === generation) inflight = null })
  return inflight
}

/** Force a fresh read, even when another read is still in flight. */
export function refreshTtsStatus(): Promise<void> {
  inflight = null
  return ensureTtsStatus()
}
