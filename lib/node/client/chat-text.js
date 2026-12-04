/**
 * Find the prose of one finalized assistant message in the Chat snapshot.
 * Reasoning and tool blocks are deliberately not spoken.
 * @module dsh-ru-tts/client/chat-text
 */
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
//# sourceMappingURL=chat-text.js.map