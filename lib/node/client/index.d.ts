/**
 * Local speech synthesis, browser half.
 *
 * Two contributions: the plugin's configuration card on the Plugins page and
 * one speak action on every finalized assistant message. No dock, no separate
 * player surface, no dictionary or cache controls live here.
 * @module dsh-ru-tts/client
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { BundleConfigCardProps, SpeakActionProps } from './slots.ts';
export type { BundleConfigCardProps, SpeakActionProps };
/** Required client services. */
export declare const inject: string[];
/** Register the card and the speak action. */
export declare function apply(ctx: ClientContext): void;
