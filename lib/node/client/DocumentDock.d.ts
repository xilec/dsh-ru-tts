/**
 * The document player: one card at the bottom of the right Sidebar.
 *
 * The card is portalled into the open Sidebar panel rather than positioned over
 * the frame, so it spans the panel's full width, follows it in both the docked
 * and the fullscreen presentation, and shares its clipping. While it is mounted
 * the panel reserves its height, so the last line of the document stays above
 * the card instead of behind it.
 * @module dsh-ru-tts/client/DocumentDock
 */
import type { ReactNode } from 'react';
import type { RuTtsLocaleKey } from './locales.ts';
/** Props the overlay seat passes; the DSH typings are not part of this build. */
export interface DocumentDockProps {
    /** Localized copy. */
    readonly t: (key: RuTtsLocaleKey) => string;
}
/**
 * Render the document card inside the open Sidebar.
 * @param props - localized copy.
 * @returns the portalled card, or nothing while no document take exists.
 */
export declare function DocumentDock({ t }: DocumentDockProps): ReactNode;
