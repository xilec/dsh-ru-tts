/**
 * Per-model speech settings: which voice and reading modes each LLM model's
 * answers are spoken with.
 *
 * The DSH settings form only stores text and numbers, so the whole map rides
 * one JSON string in the plugin's settings section. This module is the single
 * parser, serializer and resolver for that string; both bundles inline it, so
 * it must stay pure (no Node or DOM APIs). The Host resolves an answer's model
 * against the parsed map on every synthesis, and the configuration card edits
 * the same map through it.
 *
 * Shape of the stored document:
 *
 * ```json
 * {
 *   "default": { "voice": "ru_m5", "codeBlockMode": "brief",
 *                "englishReading": "auto", "tableMode": "announce" },
 *   "models": { "<model id>": { "voice": "…", "codeBlockMode": "…",
 *                              "englishReading": "…", "tableMode": "…" } }
 * }
 * ```
 * @module dsh-ru-tts/model-voice-map
 */
import type { TtsEngine, TtsSettings } from './settings.ts';
import type { CodeBlockMode, TableMode } from './normalize.ts';
/** How Latin prose is read by the normalization pipeline. */
type EnglishReading = 'auto' | 'native' | 'narrated';
/** Map key of the fallback entry every unknown model resolves to. */
export declare const MODEL_MAP_DEFAULT_KEY = "default";
/** Voice a fresh install speaks with when no engine is given. */
export declare const DEFAULT_MODEL_VOICE: string;
/** One complete entry of the model voice map. */
export interface ModelSpeechSettings {
    /** Voice id; empty asks the engine for the bundle's first voice. */
    voice: string;
    /** Code block narration mode (`brief` or `full`). */
    codeBlockMode: string;
    /** English reading preference (`auto`, `native` or `narrated`). */
    englishReading: string;
    /** Markdown table mode (`full`, `announce` or `skip`). */
    tableMode: string;
}
/** The model voice map: one fallback entry plus per-model overrides. */
export interface ModelVoiceMap {
    /** Entry every model without its own entry resolves to. */
    default: ModelSpeechSettings;
    /** Entries keyed by the LLM model id that produced the answer. */
    models: Record<string, ModelSpeechSettings>;
}
/** Speech settings after validation, ready for one synthesis. */
export interface ResolvedSpeechSettings {
    /** Voice id; empty uses the bundle's first voice. */
    voice: string;
    /** Validated code block narration mode. */
    codeBlockMode: CodeBlockMode;
    /** Validated English reading preference. */
    englishReading: EnglishReading;
    /** Validated Markdown table mode. */
    tableMode: TableMode;
}
/** Raw fields a stored entry, or the legacy top-level settings, may carry. */
export interface SpeechSettingsInput {
    /** Voice id; blank wins the product default. */
    voice?: string | undefined;
    /** Code block narration mode. */
    codeBlockMode?: string | undefined;
    /** English reading preference. */
    englishReading?: string | undefined;
    /** Markdown table mode. */
    tableMode?: string | undefined;
}
/**
 * Parse the stored JSON string into a complete, validated map.
 *
 * A blank or invalid document yields the legacy-derived fallback map instead
 * of failing: a broken hand edit must never silence the engine. Per-model
 * entries inherit every field they omit from the fallback entry, and unknown
 * mode strings fall back to the product defaults.
 * @param raw - stored JSON text from the settings section.
 * @param legacy - top-level settings the old form wrote, used when the map is empty.
 * @returns the complete map with the `default` entry present.
 */
export declare function parseModelVoiceMap(raw: string | undefined, legacy?: SpeechSettingsInput, defaultVoice?: string): ModelVoiceMap;
/**
 * @param raw - stored JSON text from the settings section.
 * @returns whether the text is unset or a document of the expected shape.
 */
export declare function modelVoiceMapIsValid(raw: string | undefined): boolean;
/**
 * Serialize a map into the compact JSON string the settings section stores.
 * @param map - map to store.
 * @returns the compact JSON text with a fixed field order.
 */
export declare function serializeModelVoiceMap(map: ModelVoiceMap): string;
/**
 * Resolve one entry by model id, falling back to the `default` entry.
 * @param map - parsed model voice map.
 * @param model - LLM model id that produced the answer, when known.
 * @returns the entry to speak with.
 */
export declare function modelEntryFor(map: ModelVoiceMap, model?: string | undefined): ModelSpeechSettings;
/**
 * Voice of a saved map entry, for the card's audition.
 *
 * The card stages edits in a separate form model, so audition must read the
 * section the Host already accepted: a staged voice is not audible until Save.
 * @param section - accepted settings section, or undefined before the first save.
 * @param model - selected model id, or the default key.
 * @returns the saved voice, or blank when nothing has been saved yet.
 */
export declare function savedVoiceFor(section: TtsSettings | undefined, model?: string): string;
/**
 * Voice one engine can actually speak: the configured id when its bundle
 * offers it, else the engine's default voice, else the bundle's first voice.
 * A configured voice the bundle does not offer is never returned as effective.
 * @param offered - voice ids the selected bundle lists.
 * @param configured - voice id from the settings or a request.
 * @param engine - selected engine.
 * @returns the effective voice; the configured value stays when nothing is
 *   offered, so a caller can still surface it as unavailable.
 */
export declare function effectiveVoice(offered: readonly string[], configured: string, engine: TtsEngine): string;
/**
 * Resolve one synthesis's speech settings for an answer's model.
 * @param map - parsed model voice map.
 * @param model - LLM model id that produced the answer, when known.
 * @returns the validated settings for that synthesis.
 */
export declare function resolveSpeechSettings(map: ModelVoiceMap, model?: string | undefined): ResolvedSpeechSettings;
/**
 * Add one model entry that starts as a copy of the `default` entry.
 *
 * An id that already has an entry (or is blank / the reserved `default` key)
 * leaves the map unchanged, so adding twice never overwrites the operator's
 * tuning.
 * @param map - current map.
 * @param model - model id to add.
 * @returns a new map, or the same map when the id cannot be added.
 */
export declare function addModelEntry(map: ModelVoiceMap, model: string): ModelVoiceMap;
/**
 * Remove one model entry; the `default` entry is never removable.
 * @param map - current map.
 * @param model - model id to remove.
 * @returns a new map, or the same map when the id is absent or reserved.
 */
export declare function removeModelEntry(map: ModelVoiceMap, model: string): ModelVoiceMap;
export {};
