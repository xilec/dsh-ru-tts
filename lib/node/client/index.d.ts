/**
 * Local speech synthesis, browser half.
 *
 * Four contributions: the configuration card, a speak action on every
 * finalized assistant message, a flat speak overlay at the start of every
 * visible answer and the session-level speech dock above the composer. The
 * dock owns the only player surface.

 * @module dsh-ru-tts/client
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps } from './slots.ts';
export type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps };
/** Required client services. */
export declare const inject: string[];
/** Register the card and the speak action. */
export declare function apply(ctx: ClientContext): void;
