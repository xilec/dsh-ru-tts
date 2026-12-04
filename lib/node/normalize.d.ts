/**
 * Prepare assistant Markdown for the speech pipeline.
 *
 * Presentation markup is not words: fences, headings, emphasis, tables and
 * link targets are reduced to their spoken content before the text reaches
 * the sidecar. The normalization is intentionally shallow — the RuVox
 * pipeline owns numbers, abbreviations and pronunciation.
 * @module dsh-ru-tts/normalize
 */
/** How fenced code blocks are read. */
export type CodeBlockMode = 'brief' | 'full';
/** How Markdown tables are read. */
export type TableMode = 'full' | 'announce' | 'skip';
/** Reading preferences that change what the pipeline receives. */
export interface SpeakableTextOptions {
    codeBlockMode?: CodeBlockMode | undefined;
    tableMode?: TableMode | undefined;
}
export declare function toSpeakableText(markdown: string, options?: SpeakableTextOptions): string;
/**
 * Clamp text to a character budget, preferring the last sentence boundary.
 * @param text - normalized text.
 * @param maxChars - positive character budget.
 * @returns the whole text or a prefix ending near the budget.
 */
export declare function clampText(text: string, maxChars: number): string;
