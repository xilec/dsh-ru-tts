/**
 * Compact speak icon on the turn's completion row.
 *
 * DSH 0.2.3 has no dedicated slot above an assistant answer, so this entry
 * mounts a small copy of the speak action into the visible `turn-process` row.
 * That row exists only after the turn closes, which keeps the icon inert while
 * the final answer is still running.
 * @module dsh-ru-tts/client/SpeakStartAction
 */
import type { SpeakActionProps } from './slots.ts';
/** Mount the compact action into the matching completion row. */
export declare function SpeakStartAction(props: SpeakActionProps): import("react").ReactPortal | null;
