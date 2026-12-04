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
import { excerptOf } from "./speech-session.js";
/**
 * Extract the speakable text of one finalized assistant message.
 * @param snapshot - current Chat snapshot of the viewed Session.
 * @param messageId - durable identity of the target assistant message.
 * @returns the message's text blocks joined in order, or undefined when the
 * message is not in the loaded window.
 */
export function speakableTextFor(snapshot, messageId) {
    const matches = [];
    for (const node of snapshot.nodes.values()) {
        if (node.kind !== 'assistant-step')
            continue;
        // One narrowing cast: the store's rows are the kind-payload pairs the
        // ui-chat contract declares, keyed exactly as this check reads them.
        const candidate = node;
        const data = candidate.data;
        const blocks = data.finalNode?.blocks ?? data.blocks;
        if (data.finalNode?.messageId !== messageId)
            continue;
        const text = blocks
            .filter(block => block.kind === 'text')
            .map(block => block.text)
            .join('\n')
            .trim();
        matches.push({ anchorSeq: candidate.anchorSeq, visibility: candidate.visibility, text });
    }
    if (matches.length === 0)
        return undefined;
    // Prefer the visible rendering of the message; hidden duplicates (folded
    // process views) carry the same words.
    const preferred = matches.find(match => match.visibility === 'visible') ?? matches[0];
    return preferred.text;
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
export function speechQueue(snapshot, fallbackModel) {
    const fallback = normalizedModel(fallbackModel);
    const closingModels = closingModelMap(snapshot);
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
        const model = assistantModelOf(data) ?? closingModels.get(messageId);
        const visible = candidate.visibility === 'visible';
        const previous = found.get(messageId);
        if (previous === undefined || (visible && !previous.visible)) {
            const inheritedModel = model ?? previous?.model;
            found.set(messageId, {
                anchorSeq: candidate.anchorSeq,
                visible,
                text,
                ...(inheritedModel === undefined ? {} : { model: inheritedModel }),
            });
        }
    }
    return [...found.entries()]
        .sort((left, right) => left[1].anchorSeq - right[1].anchorSeq)
        .map(([messageId, entry]) => ({
        messageId,
        text: entry.text,
        excerpt: excerptOf(entry.text),
        ...(entry.model ?? fallback) === undefined ? {} : { model: entry.model ?? fallback },
    }));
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
export function assistantModelOf(data) {
    return normalizedModel(data.finalNode?.requestConfig?.model ?? data.finalNode?.providerMetadata?.model);
}
/**
 * Normalize one model id from the Chat snapshot or a Session projection.
 * @param value - raw model id, possibly blank.
 * @returns the trimmed id, or undefined when it names no model.
 */
function normalizedModel(value) {
    if (typeof value !== 'string')
        return undefined;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
}
/**
 * Read the model the Session currently uses for its answers.
 * @param selection - Session `modelSelection` projection value.
 * @returns the last used model, then the pending next one, or undefined.
 */
export function selectedModelOf(selection) {
    return normalizedModel(selection?.lastUsed?.model ?? selection?.next?.model);
}
/**
 * Exact model of each Turn's closing answer, when the Turn's usage accounts
 * attribute the request to one route.
 * @param snapshot - current Chat snapshot.
 * @returns closing message id to model id.
 */
function closingModelMap(snapshot) {
    const models = new Map();
    for (const node of snapshot.nodes.values()) {
        if (node.kind !== 'turn-tail')
            continue;
        const data = node.data;
        const messageId = data.closing?.finalNode.messageId;
        if (messageId === undefined)
            continue;
        const routes = data.tokenUsage?.routes;
        // Several routes mean a retry crossed models; the closing step alone is
        // not enough to pick one safely, so the Session fallback stays in charge.
        if (routes?.length !== 1)
            continue;
        const model = normalizedModel(routes[0]?.model);
        if (model !== undefined)
            models.set(messageId, model);
    }
    return models;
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
export function speechModelFor(snapshot, messageId, fallbackModel) {
    let hidden;
    let found = false;
    for (const node of snapshot.nodes.values()) {
        if (node.kind !== 'assistant-step')
            continue;
        const candidate = node;
        const data = candidate.data;
        if (data.finalNode?.messageId !== messageId)
            continue;
        found = true;
        const model = assistantModelOf(data);
        if (model === undefined)
            continue;
        if (candidate.visibility === 'visible')
            return model;
        hidden ??= model;
    }
    if (hidden !== undefined)
        return hidden;
    if (!found)
        return undefined;
    return closingModelMap(snapshot).get(messageId) ?? normalizedModel(fallbackModel);
}
//# sourceMappingURL=chat-text.js.map