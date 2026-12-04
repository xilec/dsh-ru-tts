/**
 * Collapsible settings block for the bundle configuration card.
 *
 * Native `<details>` keeps keyboard and screen-reader behavior free; the
 * component only supplies the card's title row, chevron and body spacing.
 * @module dsh-ru-tts/client/Expander
 */

import type { ReactNode } from 'react'
import { IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'

/** Props of one collapsible settings block. */
export interface ExpanderProps {
  /** Summary text shown while the block is collapsed. */
  title: string
  /** Optional explanatory line above the body. */
  hint?: string
  /** Settings rendered inside the block. */
  children: ReactNode
}

/**
 * Render one collapsible block.
 * @param props - title, optional hint and body.
 * @returns a native details element with the card's styling hooks.
 */
export function Expander({ title, hint, children }: ExpanderProps) {
  return (
    <details className="ru-tts-expander">
      <summary className="ru-tts-expanderSummary">
        <IconChevronRightOutlineRegular className="ru-tts-expanderChevron" size={15} />
        <span>{title}</span>
      </summary>
      <div className="ru-tts-expanderBody">
        {hint === undefined ? null : <p className="ru-tts-readingHint">{hint}</p>}
        {children}
      </div>
    </details>
  )
}
