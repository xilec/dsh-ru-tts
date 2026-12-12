/**
 * The status line of the document card, as one pure mapping.
 *
 * The card renders it, and a unit test tables it without a DOM, so the copy for
 * every player state stays checkable outside the browser suite.
 * @module dsh-ru-tts/client/document-status
 */
import type { DocumentSpeechState } from './document-speech.ts';
import type { RuTtsLocaleKey } from './locales.ts';
/**
 * @param state - the document take.
 * @returns the locale key naming what the card is doing.
 */
export declare function documentStatusKey(state: DocumentSpeechState): RuTtsLocaleKey;
