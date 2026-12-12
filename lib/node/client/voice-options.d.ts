/**
 * Options for the card's voice picker.
 *
 * The picker is driven by the voices the loaded bundle reports. A configured id
 * that the bundle no longer offers stays selectable until the user changes it,
 * so opening the card never silently drops a stored value.
 * @module dsh-ru-tts/client/voice-options
 */
import type { TtsVoice } from '../settings.ts';
/**
 * Build the picker's options.
 * @param voices - voices from the status view, in bundle order.
 * @param current - voice id currently shown by the form.
 * @returns the bundle voices, with an unknown current id prepended.
 */
export declare function voiceOptions(voices: readonly TtsVoice[], current: string): TtsVoice[];
/**
 * Turn manifest voice ids into picker options.
 *
 * The status route reports voice languages only after the engine loads; the
 * install probe already has the ids, so the picker can fill before warm-up.
 * @param ids - voice ids from the installed bundle's manifest.
 * @returns picker options with the language implied by the id when possible.
 */
export declare function voicesFromIds(ids: readonly string[]): TtsVoice[];
/** Localized copy the GigaEdge voices carry. */
export interface VoiceLabels {
    readonly female: string;
    readonly male: string;
}
/**
 * Present a voice id in a picker: the two GigaEdge voices carry a human label,
 * every other engine speaks its id. Both the settings card and the document
 * card build their option labels from this one function.
 * @param id - voice id from the bundle.
 * @param labels - localized female and male labels.
 * @returns the label a picker shows for this voice.
 */
export declare function voiceLabel(id: string, labels: VoiceLabels): string;
/**
 * Label map for a picker that renders the GigaEdge voices by name.
 * @param labels - localized female and male labels.
 * @returns the two ids mapped to their labels.
 */
export declare function voiceLabels(labels: VoiceLabels): Record<string, string>;
