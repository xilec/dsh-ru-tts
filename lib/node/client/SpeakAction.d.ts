/**
 * The speak entry on a finalized assistant message.
 *
 * The entry owns no audio: it registers the message with the session store and
 * starts the take in the dock, so the player survives this row unmounting.
 * @module dsh-ru-tts/client/SpeakAction
 */
import type { TtsClientError } from './api.ts';
import type { TtsErrorCode } from '../settings.ts';
import type { RuTtsLocaleKey } from './locales.ts';
import type { SpeakActionProps } from './slots.ts';
/** @param code - stable failure code, or `empty` for a text-less message. */
export declare function errorKeyForCode(code: TtsErrorCode | 'generic' | 'empty'): RuTtsLocaleKey;
/** @param failure - a client failure or the text-less sentinel. */
export declare function errorKeyFor(failure: TtsClientError | 'empty'): RuTtsLocaleKey;
/** Render one message's speak control and failure notice. */
export declare function SpeakAction({ messageId, useChat, useProjection, ensureStatus, t, compact, disabled, }: SpeakActionProps & {
    compact?: boolean;
    disabled?: boolean;
}): import("react").JSX.Element;
