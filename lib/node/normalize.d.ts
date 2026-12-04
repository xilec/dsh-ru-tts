/**
 * Prepare assistant Markdown for the speech pipeline.
 *
 * Presentation markup is not words: fences, headings, emphasis, tables and
 * link targets are reduced to their spoken content before the text reaches
 * the sidecar. The normalization is intentionally shallow — the RuVox
 * pipeline owns numbers, abbreviations and pronunciation.
 * @module dsh-ru-tts/normalize
 */
/**
 * Convert Markdown into plain speakable text.
 * @param markdown - raw assistant reply.
 * @returns lines of speakable text.
 */
export declare function toSpeakableText(markdown: string): string;
/**
 * Clamp text to a character budget, preferring the last sentence boundary.
 * @param text - normalized text.
 * @param maxChars - positive character budget.
 * @returns the whole text or a prefix ending near the budget.
 */
export declare function clampText(text: string, maxChars: number): string;
