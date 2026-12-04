/**
 * Find the prose of one finalized assistant message in the Chat snapshot.
 * Reasoning and tool blocks are deliberately not spoken.
 * @module dsh-ru-tts/client/chat-text
 */
import type { ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client';
import type { MessageId } from '@deepseek-ai/dsh-api-remotes/client';
/** The speakable text of one message, or undefined when it is not loaded. */
export declare function speakableTextFor(snapshot: ChatSnapshot, messageId: MessageId): string | undefined;
