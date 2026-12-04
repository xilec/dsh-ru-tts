/**
 * Prepare assistant Markdown for the speech pipeline.
 *
 * Presentation markup is not words: fences, headings, emphasis, tables and
 * link targets are reduced to their spoken content before the text reaches
 * the sidecar. The normalization is intentionally shallow — the RuVox
 * pipeline owns numbers, abbreviations and pronunciation.
 * @module dsh-ru-tts/normalize
 */
/** Spoken note standing in for a fenced code block. */
const CODE_NOTE = 'Код пропущен.';
/**
 * Convert Markdown into plain speakable text.
 * @param markdown - raw assistant reply.
 * @returns lines of speakable text.
 */
export function toSpeakableText(markdown) {
    let text = markdown;
    text = text.replace(/(?:```|~~~)[\s\S]*?(?:```|~~~)/g, `\n${CODE_NOTE}\n`);
    text = text.replace(/`([^`\n]*)`/g, '$1');
    text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    text = text.replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1');
    text = text.replace(/^\[[^\]]*\]:[^\n]*$/gmu, '');
    text = text.replace(/<[^>\n]+>/g, '');
    text = text.replace(/^\s{0,3}#{1,6}\s+/gmu, '');
    text = text.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gmu, '');
    text = text.replace(/^\s{0,3}>\s?/gmu, '');
    text = text.replace(/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/gmu, '\n');
    text = text.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*\s*$/gmu, '');
    text = text.replace(/\s*\|\s*/g, ', ');
    text = text.replace(/(\*\*|__|~~)/g, '');
    text = text.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '$1');
    text = text.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1');
    text = text.replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1');
    text = text.replace(/[ \t]+/g, ' ');
    return text.split('\n').map(line => line.trim()).filter(line => line !== '').join('\n').trim();
}
/**
 * Clamp text to a character budget, preferring the last sentence boundary.
 * @param text - normalized text.
 * @param maxChars - positive character budget.
 * @returns the whole text or a prefix ending near the budget.
 */
export function clampText(text, maxChars) {
    if (!Number.isFinite(maxChars) || maxChars <= 0 || text.length <= maxChars)
        return text;
    const prefix = text.slice(0, maxChars);
    const boundary = Math.max(prefix.lastIndexOf('.'), prefix.lastIndexOf('!'), prefix.lastIndexOf('?'), prefix.lastIndexOf('…'));
    return boundary > maxChars / 2 ? prefix.slice(0, boundary + 1) : prefix;
}
//# sourceMappingURL=normalize.js.map