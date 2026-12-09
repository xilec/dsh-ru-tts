/**
 * Visibility state of the speak overlay: which Assistant rows finished and
 * who deserves the two-second reveal.
 *
 * The overlay itself is a browser component, but the decision "this row just
 * finished while the user could see it" is pure and lives here so it can be
 * unit tested without a DOM.
 * @module dsh-ru-tts/client/overlay-state
 */

// Type-only: the Chat contract already owns the lifecycle vocabulary.
import type { AssistantChatData } from '@deepseek-ai/dsh-client-ui-chat/client'

/** Lifecycle of one Assistant step as the Chat snapshot reports it. */
export type ReplyStatus = AssistantChatData['status']

/** One reply-bearing Assistant row the overlay can anchor a button to. */
export interface ReplyRow {
  /** Stable Chat node key; the row carries it as `data-chat-node-key`. */
  readonly nodeKey: string
  readonly status: ReplyStatus
  /** Durable message identity, present once the Assistant step is finalized. */
  readonly messageId?: string
  /** The message's prose joined in order; empty when it has no text. */
  readonly text: string
  /** The LLM model that produced the message, when the record carries it. */
  readonly model?: string
}

/**
 * Project the current rows onto the status map the next observation compares
 * against.
 * @param rows - reply rows of the current snapshot.
 * @returns node key to lifecycle status.
 */
export function replyStatuses(rows: ReadonlyMap<string, ReplyRow>): Map<string, ReplyStatus> {
  const statuses = new Map<string, ReplyStatus>()
  for (const [nodeKey, row] of rows) statuses.set(nodeKey, row.status)
  return statuses
}

/**
 * Rows that stopped streaming in this observation and could be seen when they
 * did.
 *
 * A row flashes only when the previous observation already knew it as
 * `running`; a row first seen after it finished is history, a row revealed by
 * expanding a folded process, or a row loaded with a session, and must not
 * animate. A row without a durable message identity or without prose has
 * nothing to speak.
 * @param previous - statuses from the previous observation.
 * @param rows - reply rows of the current snapshot.
 * @param visible - whether the row is mounted inside the transcript viewport.
 * @returns node keys that should flash now.
 */
export function finishedVisibly(
  previous: ReadonlyMap<string, ReplyStatus>,
  rows: ReadonlyMap<string, ReplyRow>,
  visible: (nodeKey: string) => boolean,
): string[] {
  const finished: string[] = []
  for (const [nodeKey, row] of rows) {
    if (previous.get(nodeKey) !== 'running') continue
    if (row.status === 'running') continue
    if (row.messageId === undefined || row.text === '') continue
    if (!visible(nodeKey)) continue
    finished.push(nodeKey)
  }
  return finished
}

/** How long a settled answer keeps its button revealed without hover. */
export const OVERLAY_FLASH_MS = 2_000
