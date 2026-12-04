/**
 * The session speech dock: one full-width row above the composer.
 *
 * It is the only player surface. It stays mounted while the transcript scrolls
 * or a message row is virtualized, identifies the answer being played and moves
 * through the session's answer queue without closing on outside clicks.
 * @module dsh-ru-tts/client/SpeechDock
 */
import type { SpeechDockProps } from './slots.ts';
/** Render the dock while a session has a take. */
export declare function SpeechDock({ sessionId, useChat, useProjection, t }: SpeechDockProps): import("react").JSX.Element | null;
