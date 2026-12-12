/**
 * Local speech synthesis, browser half.
 *
 * Contributions: the configuration card, a speak action on every finalized
 * assistant message, a flat speak overlay at the start of every visible answer,
 * the session-level speech dock above the composer, and the document seats -
 * a corner control over a .txt/.md preview, a `file` context-menu entry and the
 * card pinned to the right Sidebar's panel. The docks own the player surfaces.
 *
 * @module dsh-ru-tts/client
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps } from './slots.ts';
export type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps };
/** Required client services. */
export declare const inject: string[];
/** Register the card and the speak action. */
export declare function apply(ctx: ClientContext): void;
