/**
 * Find the prose of one finalized assistant message in the Chat snapshot.
 * Reasoning and tool blocks are deliberately not spoken.
 * @module dsh-ru-tts/client/chat-text
 */

import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { AssistantChatData, ChatNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { MessageId } from '@deepseek-ai/dsh-api-remotes/client'

/** The speakable text of one message, or undefined when it is not loaded. */
export function speakableTextFor(snapshot: ChatSnapshot, messageId: MessageId): string | undefined {
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'assistant-step') continue
    const data = (node as ChatNode<'assistant-step'>).data as AssistantChatData
    const final = data.finalNode
    if (final === undefined || final.messageId !== messageId) continue
    const blocks = final.blocks ?? data.blocks
    const text = blocks
      .filter(block => block.kind === 'text')
      .map(block => block.text)
      .join('\n')
      .trim()
    if (text !== '') return text
  }
  return undefined
}
