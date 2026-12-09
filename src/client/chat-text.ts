/**
 * Locate one finalized assistant message's speakable text in the Chat snapshot.
 *
 * The `conversation.chat.assistant-actions` seat receives only the durable
 * `messageId`, so the entry derives the words it speaks from the current
 * Conversation binding: the settled assistant node carrying that message id
 * supplies its text blocks. Reasoning and tool-call blocks are never spoken —
 * the message's prose is what the action row belongs to.
 * @module dsh-ru-tts/client/chat-text
 */

// Type-only: pulls the ui-chat contract's Chat snapshot and node vocabulary.
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {
  AssistantChatData, ChatNode, ChatSnapshot, TurnTailChatData,
} from '@deepseek-ai/dsh-client-ui-chat/client'
// Type-only: the durable message identity the action seat carries.
import type { MessageId } from '@deepseek-ai/dsh-api-remotes/client'
import { excerptOf, type SpeechEntry } from './speech-session.ts'
import type { ReplyRow } from './overlay-state.ts'

/**
 * Extract the speakable text of one finalized assistant message.
 * @param snapshot - current Chat snapshot of the viewed Session.
 * @param messageId - durable identity of the target assistant message.
 * @returns the message's text blocks joined in order, or undefined when the
 * message is not in the loaded window.
 */
export function speakableTextFor(snapshot: ChatSnapshot, messageId: MessageId): string | undefined {
  const matches: { anchorSeq: number; visibility: string; text: string }[] = []
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'assistant-step') continue
    // One narrowing cast: the store's rows are the kind-payload pairs the
    // ui-chat contract declares, keyed exactly as this check reads them.
    const candidate = node as ChatNode<'assistant-step'>
    const data = candidate.data as AssistantChatData
    if (data.finalNode?.messageId !== messageId) continue
    matches.push({
      anchorSeq: candidate.anchorSeq,
      visibility: candidate.visibility,
      text: replyTextOf(data),
    })
  }
  if (matches.length === 0) return undefined
  // Prefer the visible rendering of the message; hidden duplicates (folded
  // process views) carry the same words.
  const preferred = matches.find(match => match.visibility === 'visible') ?? matches[0]
  return preferred.text
}

/**
 * Every finalized assistant answer the session can read aloud, in order.
 *
 * A message can appear twice in the snapshot (folded process view plus the
 * visible reply); the visible copy wins and the message id deduplicates them.
 * @param snapshot - current Chat snapshot.
 * @param fallbackModel - Session model selection used when an answer record
 *   carries no model metadata (DSH 0.2.3 does not project it into Chat nodes).
 * @returns one queue entry per speakable assistant message.
 */
export function speechQueue(snapshot: ChatSnapshot, fallbackModel?: string | undefined): SpeechEntry[] {
  const fallback = normalizedModel(fallbackModel)
  const closingModels = closingModelMap(snapshot)
  const found = new Map<MessageId, { anchorSeq: number; visible: boolean; text: string; model?: string }>()
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'assistant-step') continue
    const candidate = node as ChatNode<'assistant-step'>
    const data = candidate.data as AssistantChatData
    const messageId = data.finalNode?.messageId
    if (messageId === undefined) continue
    const text = replyTextOf(data)
    if (text === '') continue
    const model = assistantModelOf(data) ?? closingModels.get(messageId)
    const visible = candidate.visibility === 'visible'
    const previous = found.get(messageId)
    if (previous === undefined || (visible && !previous.visible)) {
      const inheritedModel = model ?? previous?.model
      found.set(messageId, {
        anchorSeq: candidate.anchorSeq,
        visible,
        text,
        ...(inheritedModel === undefined ? {} : { model: inheritedModel }),
      })
    }
  }
  return [...found.entries()]
    .sort((left, right) => left[1].anchorSeq - right[1].anchorSeq)
    .map(([messageId, entry]) => ({
      messageId,
      text: entry.text,
      excerpt: excerptOf(entry.text),
      ...(entry.model ?? fallback) === undefined ? {} : { model: entry.model ?? fallback },
    }))
}

/**
 * The prose of one Assistant message: text blocks joined in order.
 * Reasoning and Tool-call blocks are never spoken.
 * @param data - one assistant-step payload from the Chat snapshot.
 * @returns the trimmed prose, or an empty string.
 */
function replyTextOf(data: AssistantChatData): string {
  const blocks = data.finalNode?.blocks ?? data.blocks
  return blocks
    .filter(block => block.kind === 'text')
    .map(block => block.text)
    .join('\n')
    .trim()
}

/**
 * Every reply-bearing Assistant row of the transcript, keyed by Chat node key.
 *
 * Unlike `speechQueue`, this keeps one entry per Chat node so a DOM row can be
 * matched to its own message, and it also includes a row that is still
 * streaming (without a durable id) so the overlay can observe it finish.
 * Reasoning-only and Tool-only steps are absent; the rendered group part
 * decides which row is shown.
 * @param snapshot - current Chat snapshot of the viewed Session.
 * @param fallbackModel - Session model selection used when a record carries none.
 * @returns node key to reply row.
 */
export function replyRows(
  snapshot: ChatSnapshot,
  fallbackModel?: string | undefined,
): Map<string, ReplyRow> {
  const fallback = normalizedModel(fallbackModel)
  const closingModels = closingModelMap(snapshot)
  const rows = new Map<string, ReplyRow>()
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'assistant-step') continue
    const candidate = node as ChatNode<'assistant-step'>
    const data = candidate.data as AssistantChatData
    const text = replyTextOf(data)
    if (text === '') continue
    const messageId = data.finalNode?.messageId
    const model = assistantModelOf(data)
      ?? (messageId === undefined ? undefined : closingModels.get(messageId))
      ?? fallback
    rows.set(candidate.key, {
      nodeKey: candidate.key,
      status: data.status,
      ...(messageId === undefined ? {} : { messageId }),
      text,
      ...(model === undefined ? {} : { model }),
    })
  }
  return rows
}

/**
 * The LLM model that produced one assistant message, when the record carries it.
 *
 * The durable assistant record reports the provider call that produced it;
 * `requestConfig` is the fuller record and `providerMetadata` its compact
 * identity, so either answers. Browser-side resolution only needs the id: the
 * Host maps it to speech settings.
 * @param data - one assistant-step payload from the Chat snapshot.
 * @returns the model id, or undefined when the record carries none.
 */
export function assistantModelOf(data: AssistantChatData): string | undefined {
  return normalizedModel(
    data.finalNode?.requestConfig?.model ?? data.finalNode?.providerMetadata?.model,
  )
}

/**
 * Normalize one model id from the Chat snapshot or a Session projection.
 * @param value - raw model id, possibly blank.
 * @returns the trimmed id, or undefined when it names no model.
 */
function normalizedModel(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Structural slice of the Session `modelSelection` projection. */
export interface SessionModelSelection {
  /** Selection of the latest recorded model request. */
  readonly lastUsed?: { readonly model?: string } | null
  /** Selection the next model step will use. */
  readonly next?: { readonly model?: string } | null
}

/**
 * Read the model the Session currently uses for its answers.
 * @param selection - Session `modelSelection` projection value.
 * @returns the last used model, then the pending next one, or undefined.
 */
export function selectedModelOf(selection: SessionModelSelection | undefined): string | undefined {
  return normalizedModel(selection?.lastUsed?.model ?? selection?.next?.model)
}

/**
 * Exact model of each Turn's closing answer, when the Turn's usage accounts
 * attribute the request to one route.
 * @param snapshot - current Chat snapshot.
 * @returns closing message id to model id.
 */
function closingModelMap(snapshot: ChatSnapshot): Map<MessageId, string> {
  const models = new Map<MessageId, string>()
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'turn-tail') continue
    const data = node.data as TurnTailChatData
    const messageId = data.closing?.finalNode.messageId
    if (messageId === undefined) continue
    const routes = data.tokenUsage?.routes
    // Several routes mean a retry crossed models; the closing step alone is
    // not enough to pick one safely, so the Session fallback stays in charge.
    if (routes?.length !== 1) continue
    const model = normalizedModel(routes[0]?.model)
    if (model !== undefined) models.set(messageId, model)
  }
  return models
}

/**
 * Locate the model that produced one finalized assistant message.
 *
 * The Chat projection currently omits the durable message's provider
 * metadata, so the Session's selected model is the fallback for a message
 * that is present but has no per-message model.
 * @param snapshot - current Chat snapshot of the viewed Session.
 * @param messageId - durable identity of the target assistant message.
 * @param fallbackModel - Session model selection to use when the message has
 *   no per-message model metadata.
 * @returns the model id, or undefined when the message is outside the loaded
 * window or carries none.
 */
export function speechModelFor(
  snapshot: ChatSnapshot,
  messageId: MessageId,
  fallbackModel?: string | undefined,
): string | undefined {
  let hidden: string | undefined
  let found = false
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'assistant-step') continue
    const candidate = node as ChatNode<'assistant-step'>
    const data = candidate.data as AssistantChatData
    if (data.finalNode?.messageId !== messageId) continue
    found = true
    const model = assistantModelOf(data)
    if (model === undefined) continue
    if (candidate.visibility === 'visible') return model
    hidden ??= model
  }
  if (hidden !== undefined) return hidden
  if (!found) return undefined
  return closingModelMap(snapshot).get(messageId) ?? normalizedModel(fallbackModel)
}
