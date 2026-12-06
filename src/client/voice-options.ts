/**
 * Options for the card's voice picker.
 *
 * The picker is driven by the voices the loaded bundle reports. A configured id
 * that the bundle no longer offers stays selectable until the user changes it,
 * so opening the card never silently drops a stored value.
 * @module dsh-ru-tts/client/voice-options
 */

import type { TtsVoice } from '../settings.ts'

/**
 * Build the picker's options.
 * @param voices - voices from the status view, in bundle order.
 * @param current - voice id currently shown by the form.
 * @returns the bundle voices, with an unknown current id prepended.
 */
export function voiceOptions(voices: readonly TtsVoice[], current: string): TtsVoice[] {
  const options = [...voices]
  if (current !== '' && !options.some(voice => voice.id === current)) {
    options.unshift({ id: current, language: '' })
  }
  return options
}

/**
 * Turn manifest voice ids into picker options.
 *
 * The status route reports voice languages only after the engine loads; the
 * install probe already has the ids, so the picker can fill before warm-up.
 * @param ids - voice ids from the installed bundle's manifest.
 * @returns picker options with the language implied by the id when possible.
 */
export function voicesFromIds(ids: readonly string[]): TtsVoice[] {
  return ids.map((id) => {
    if (id.startsWith('ru_')) return { id, language: 'ru' }
    if (id.startsWith('eng_')) return { id, language: 'en' }
    return { id, language: '' }
  })
}
