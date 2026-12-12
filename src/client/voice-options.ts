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

/** Localized copy the GigaEdge voices carry. */
export interface VoiceLabels {
  readonly female: string
  readonly male: string
}

/**
 * Present a voice id in a picker: the two GigaEdge voices carry a human label,
 * every other engine speaks its id. Both the settings card and the document
 * card build their option labels from this one function.
 * @param id - voice id from the bundle.
 * @param labels - localized female and male labels.
 * @returns the label a picker shows for this voice.
 */
export function voiceLabel(id: string, labels: VoiceLabels): string {
  if (id === 'voice_1') return `${labels.female} (voice_1)`
  if (id === 'voice_2') return `${labels.male} (voice_2)`
  return id
}

/**
 * Label map for a picker that renders the GigaEdge voices by name.
 * @param labels - localized female and male labels.
 * @returns the two ids mapped to their labels.
 */
export function voiceLabels(labels: VoiceLabels): Record<string, string> {
  return {
    voice_1: voiceLabel('voice_1', labels),
    voice_2: voiceLabel('voice_2', labels),
  }
}
