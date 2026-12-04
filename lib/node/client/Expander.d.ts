/**
 * Collapsible settings block for the bundle configuration card.
 *
 * Native `<details>` keeps keyboard and screen-reader behavior free; the
 * component only supplies the card's title row, chevron and body spacing.
 * @module dsh-ru-tts/client/Expander
 */
import type { ReactNode } from 'react';
/** Props of one collapsible settings block. */
export interface ExpanderProps {
    /** Summary text shown while the block is collapsed. */
    title: string;
    /** Optional explanatory line above the body. */
    hint?: string;
    /** Settings rendered inside the block. */
    children: ReactNode;
}
/**
 * Render one collapsible block.
 * @param props - title, optional hint and body.
 * @returns a native details element with the card's styling hooks.
 */
export declare function Expander({ title, hint, children }: ExpanderProps): import("react").JSX.Element;
