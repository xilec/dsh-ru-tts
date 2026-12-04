/**
 * Browser → Host route calls. The page sends text and receives WAV bytes;
 * stable failure codes arrive as JSON on non-2xx answers.
 * @module dsh-ru-tts/client/api
 */

import {
  RU_TTS_BUNDLE_PATH, RU_TTS_STATUS_PATH, RU_TTS_SYNTHESIZE_PATH,
} from '../settings.ts'
import type { BundleSnapshot, TtsErrorCode, TtsStatusView, TtsSynthesizeRequest } from '../settings.ts'

/** A route failure carrying the Host's stable code. */
export class TtsClientError extends Error {
  constructor(readonly code: TtsErrorCode | 'generic', message: string) {
    super(message)
    this.name = 'TtsClientError'
  }
}

/** Decode a JSON error body, falling back to the HTTP status. */
async function failure(response: Response, verb: string): Promise<TtsClientError> {
  try {
    const body = await response.json() as { error?: { code?: unknown; message?: unknown } }
    const code = typeof body.error?.code === 'string' ? body.error.code as TtsErrorCode : 'generic'
    const message = typeof body.error?.message === 'string'
      ? body.error.message
      : `${verb} failed with HTTP ${response.status}`
    return new TtsClientError(code, message)
  } catch {
    return new TtsClientError('generic', `${verb} failed with HTTP ${response.status}`)
  }
}

/** Read the engine status mirror without loading the model. */
export async function fetchTtsStatus(): Promise<TtsStatusView> {
  const response = await fetch(RU_TTS_STATUS_PATH, { method: 'GET', cache: 'no-store' })
  if (!response.ok) throw await failure(response, 'status')
  return await response.json() as TtsStatusView
}

/** Synthesize one text into a WAV blob. */
export async function requestSpeech(request: TtsSynthesizeRequest): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(RU_TTS_SYNTHESIZE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
  } catch (error) {
    throw new TtsClientError('generic', error instanceof Error ? error.message : String(error))
  }
  if (response.ok) return await response.blob()
  throw await failure(response, 'synthesize')
}

/** Read the bundle download snapshot. */
export async function fetchBundleStatus(): Promise<BundleSnapshot> {
  const response = await fetch(RU_TTS_BUNDLE_PATH, { method: 'GET', cache: 'no-store' })
  if (!response.ok) throw await failure(response, 'bundle status')
  return await response.json() as BundleSnapshot
}

/** Start a bundle download. */
export async function startBundleDownload(): Promise<BundleSnapshot> {
  const response = await fetch(RU_TTS_BUNDLE_PATH, { method: 'POST', body: '{}' })
  if (response.status === 202) return await response.json() as BundleSnapshot
  throw await failure(response, 'bundle start')
}

/** Cancel the running bundle download. */
export async function cancelBundleDownload(): Promise<void> {
  const response = await fetch(RU_TTS_BUNDLE_PATH, { method: 'DELETE' })
  if (!response.ok && response.status !== 204) throw await failure(response, 'bundle cancel')
}
