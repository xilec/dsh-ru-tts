/**
 * Speak buttons overlaid on every visible assistant answer.
 *
 * Chat exposes no slot at the start of an Assistant message: the action strip
 * sits under the closing answer only, and the turn-process header belongs to
 * the folded process rather than to the text. This manager therefore anchors a
 * flat button to each rendered Assistant row, reads the message from the Chat
 * snapshot and portals the control into the row without changing its layout.
 *
 * Visibility is CSS-driven (pointer over the hit area, keyboard focus); the
 * manager only owns the short reveal after an answer stops streaming while the
 * user can see it. The session dock remains the only player surface.
 * @module dsh-ru-tts/client/SpeakOverlays
 */
import type { SpeakOverlayProps } from './slots.ts';
/**
 * Attach one speak button to each visible Assistant answer of the session.
 *
 * Rendered in the composer dock seat so it lives for the whole Session and can
 * follow row mounting, folding and scrolling without owning any audio.
 */
export declare function SpeakOverlays({ sessionId, useChat, useProjection, ensureStatus, t, }: SpeakOverlayProps): import("react").JSX.Element;
