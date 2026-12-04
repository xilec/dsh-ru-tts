/**
 * Find the prose of one finalized assistant message in the Chat snapshot.
 * Reasoning and tool blocks are deliberately not spoken.
 * @module dsh-ru-tts/client/chat-text
 */
import { excerptOf } from "./speech-session.js";
/** The speakable text of one message, or undefined when it is not loaded. */
export function speakableTextFor(snapshot, messageId) {
    for (const node of snapshot.nodes.values()) {
        if (node.kind !== 'assistant-step')
            continue;
        const data = node.data;
        const final = data.finalNode;
        if (final === undefined || final.messageId !== messageId)
            continue;
        const blocks = final.blocks ?? data.blocks;
        const text = blocks
            .filter(block => block.kind === 'text')
            .map(block => block.text)
            .join('\n')
            .trim();
        if (text !== '')
            return text;
    }
    return undefined;
}
/**
 * Every finalized assistant answer in anchor order, deduplicated by message
 * id. Hidden folded copies never outrank the visible rendering.
 * @param snapshot - current Chat snapshot.
 * @returns the queue the speech dock shows.
 */
export function speechQueue(snapshot) {
    const found = new Map();
    for (const node of snapshot.nodes.values()) {
        if (node.kind !== 'assistant-step')
            continue;
        const candidate = node;
        const data = candidate.data;
        const messageId = data.finalNode?.messageId;
        if (messageId === undefined)
            continue;
        const blocks = data.finalNode?.blocks ?? data.blocks;
        const text = blocks
            .filter(block => block.kind === 'text')
            .map(block => block.text)
            .join('\n')
            .trim();
        if (text === '')
            continue;
        const visible = candidate.visibility === 'visible';
        const previous = found.get(messageId);
        if (previous === undefined || (visible && !previous.visible)) {
            found.set(messageId, { seq: candidate.anchorSeq, visible, text });
        }
    }
    return [...found.entries()]
        .sort((left, right) => left[1].seq - right[1].seq)
        .map(([messageId, entry]) => ({
        messageId, text: entry.text, excerpt: excerptOf(entry.text),
    }));
}
//# sourceMappingURL=chat-text.js.map