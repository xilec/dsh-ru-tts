/**
 * Glyph of the read-aloud context-menu entry.
 * @module dsh-ru-tts/client/DocumentMenuIcon
 */

import type { ReactNode } from 'react'
import { IconSpeakerOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'

/**
 * Render the entry's icon.
 * @returns the speaker glyph the menu sizes and colors.
 */
export function DocumentMenuIcon(): ReactNode {
  return <IconSpeakerOutlineRegular size={14} />
}
