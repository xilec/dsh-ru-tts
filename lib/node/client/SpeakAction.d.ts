/**
 * The one action contributed to each finalized assistant message: stream the
 * reply through the Host, play the first frames as they arrive and share one
 * session-level player with the other speak entries.
 * @module dsh-ru-tts/client/SpeakAction
 */
import type { TtsClientError } from './api.ts';
import type { RuTtsLocaleKey } from './locales.ts';
import type { SpeakActionProps } from './slots.ts';
/** Map a stable failure code onto localized copy. */
export declare function errorKeyFor(failure: TtsClientError | 'empty' | string): RuTtsLocaleKey;
/** Render one assistant message's speak action. */
export declare function SpeakAction({ messageId, useChat, ensureStatus, synthesize, t }: SpeakActionProps): import("react").JSX.Element;
