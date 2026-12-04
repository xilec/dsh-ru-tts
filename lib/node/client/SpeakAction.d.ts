/**
 * The one action contributed to each finalized assistant message: synthesize
 * the message through the Host route and play the returned WAV. There is no
 * dock and no visible player — only the action button and its state.
 * @module dsh-ru-tts/client/SpeakAction
 */
import { TtsClientError } from './api.ts';
import type { RuTtsLocaleKey } from './locales.ts';
import type { SpeakActionProps } from './slots.ts';
/** Map a stable failure code onto localized copy. */
export declare function errorKeyFor(failure: TtsClientError | 'empty'): RuTtsLocaleKey;
/** Render one assistant message's speak action. */
export declare function SpeakAction({ messageId, useChat, ensureStatus, synthesize, t }: SpeakActionProps): import("react").JSX.Element;
