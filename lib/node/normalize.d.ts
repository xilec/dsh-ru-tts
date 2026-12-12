/**
 * Prepare request text for the speech pipeline.
 *
 * Presentation markup is not words: fences, headings, emphasis, tables and
 * link targets are reduced to their spoken content before the text reaches
 * the sidecar. A request may instead declare plain text, which passes through
 * unchanged, and a document read is measured against its own budget. The
 * normalization is intentionally shallow — the RuVox pipeline owns numbers,
 * abbreviations and pronunciation.
 * @module dsh-ru-tts/normalize
 */
import type { SpeechBudget, SpeechTextFormat } from './settings.ts';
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
/** How one request declares its text and the budget it is measured against. */
export interface SpeechPreparationOptions extends SpeakableTextOptions {
    /** Markup form of the text; `markdown` when omitted. */
    format?: SpeechTextFormat | undefined;
    /** Budget to clamp to; `reply` when omitted. */
    budget?: SpeechBudget | undefined;
    /** Reply budget from the settings; ignored for a document read. */
    maxChars: number;
}
/**
 * Prepare one request's text: reduce presentation Markdown unless the request
 * declares plain text, then clamp it to the budget its kind allows.
 * @param text - request text as the caller sent it.
 * @param options - format, budget, reply budget and Markdown reading modes.
 * @returns text ready for the sidecar; empty when nothing speakable is left.
 */
export declare function prepareSpeechText(text: string, options: SpeechPreparationOptions): string;
