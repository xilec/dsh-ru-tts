/**
 * Find the prose of one finalized assistant message in the Chat snapshot.
 * Reasoning and tool blocks are deliberately not spoken.
 * @module dsh-ru-tts/client/chat-text
 */

import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { AssistantChatData, ChatNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { MessageId } from '@deepseek-ai/dsh-api-remotes/client'
import { excerptOf } from './speech-session.ts'
import type { SpeechEntry } from './speech-session.ts'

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

/**
 * Every finalized assistant answer in anchor order, deduplicated by message
 * id. Hidden folded copies never outrank the visible rendering.
 * @param snapshot - current Chat snapshot.
 * @returns the queue the speech dock shows.
 */
export function speechQueue(snapshot: ChatSnapshot): SpeechEntry[] {
  const found = new Map<string, { seq: number; visible: boolean; text: string }>()
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'assistant-step') continue
    const candidate = node as ChatNode<'assistant-step'>
    const data = candidate.data as AssistantChatData
    const messageId = data.finalNode?.messageId
    if (messageId === undefined) continue
    const blocks = data.finalNode?.blocks ?? data.blocks
    const text = blocks
      .filter(block => block.kind === 'text')
      .map(block => block.text)
      .join('\n')
      .trim()
    if (text === '') continue
    const visible = candidate.visibility === 'visible'
    const previous = found.get(messageId)
    if (previous === undefined || (visible && !previous.visible)) {
      found.set(messageId, { seq: candidate.anchorSeq, visible, text })
    }
  }
  return [...found.entries()]
    .sort((left, right) => left[1].seq - right[1].seq)
    .map(([messageId, entry]) => ({
      messageId, text: entry.text, excerpt: excerptOf(entry.text),
    }))
}

