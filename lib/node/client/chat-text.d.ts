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
import type { AssistantChatData, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client';
import type { MessageId } from '@deepseek-ai/dsh-api-remotes/client';
import { type SpeechEntry } from './speech-session.ts';
/**
 * Extract the speakable text of one finalized assistant message.
 * @param snapshot - current Chat snapshot of the viewed Session.
 * @param messageId - durable identity of the target assistant message.
 * @returns the message's text blocks joined in order, or undefined when the
 * message is not in the loaded window.
 */
export declare function speakableTextFor(snapshot: ChatSnapshot, messageId: MessageId): string | undefined;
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
export declare function speechQueue(snapshot: ChatSnapshot, fallbackModel?: string | undefined): SpeechEntry[];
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
export declare function assistantModelOf(data: AssistantChatData): string | undefined;
/** Structural slice of the Session `modelSelection` projection. */
export interface SessionModelSelection {
    /** Selection of the latest recorded model request. */
    readonly lastUsed?: {
        readonly model?: string;
    } | null;
    /** Selection the next model step will use. */
    readonly next?: {
        readonly model?: string;
    } | null;
}
/**
 * Read the model the Session currently uses for its answers.
 * @param selection - Session `modelSelection` projection value.
 * @returns the last used model, then the pending next one, or undefined.
 */
export declare function selectedModelOf(selection: SessionModelSelection | undefined): string | undefined;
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
export declare function speechModelFor(snapshot: ChatSnapshot, messageId: MessageId, fallbackModel?: string | undefined): string | undefined;
