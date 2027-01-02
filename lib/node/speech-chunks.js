/**
 * One sidecar request per speech chunk.
 *
 * The sidecar runs one job at a time and every request carries a deadline, so
 * a whole document cannot travel as a single synthesis: a long file would hold
 * the worker past the deadline and make the requests queued behind it fail. A
 * document is therefore split at sentence ends into request-sized chunks, and
 * the chunks replay through the same stream in order.
 *
 * The split preserves the text: `chunks.join('') === text`, so nothing is
 * dropped and the engine sees the same characters it would have seen whole.
 * @module dsh-ru-tts/speech-chunks
 */
import { DEFAULT_MAX_CHARS } from "./settings.js";
/** A sentence terminator that can end a chunk; the space form keeps `3.14` whole. */
const SENTENCE_END = /[.!?…](\s|$)/g;
/** Warm-up budget of the first streamed request, so early words arrive fast. */
export const WARMUP_MAX_CHARS = 120;
/** Growth of the warm-up budgets toward `maxChars`: a later request must not
 * synthesize longer than the audio already buffered, or the painter stalls.
 * With the default warm-up budget (120) the ramp reaches the cap on its first
 * step for `maxChars <= 480` and is skipped entirely for `maxChars <= 120`. */
const WARMUP_BUDGET_GROWTH = 4;
/**
 * Split one speech text into request-sized chunks.
 *
 * A progressive split gives the first request a shorter budget and grows the
 * later budgets toward `maxChars`: the words of the opening reach the painter
 * while the rest is still being synthesized, and every later request finishes
 * well within the audio the earlier chunks already buffered.
 * @param text - prepared, speakable text.
 * @param maxChars - character budget for one sidecar request.
 * @param firstMaxChars - optional warm-up budget of the first chunk, capped by
 * `maxChars`; the later budgets grow by `WARMUP_BUDGET_GROWTH` up to `maxChars`.
 * When `maxChars` is at most four times the first budget the ramp reaches the
 * cap on its first step, and when it does not exceed the first budget the ramp
 * is skipped.
 * @returns chunks whose concatenation is the input, empty for empty input.
 */
export function chunkSpeech(text, maxChars = DEFAULT_MAX_CHARS, firstMaxChars) {
    if (text === '')
        return [];
    if (maxChars <= 0)
        throw new RangeError('maxChars must be positive');
    if (firstMaxChars !== undefined && firstMaxChars <= 0) {
        throw new RangeError('firstMaxChars must be positive');
    }
    const chunks = [];
    let rest = text;
    let budget = firstMaxChars === undefined ? maxChars : Math.min(maxChars, firstMaxChars);
    while (rest.length > budget) {
        const cut = cutIndex(rest, budget);
        chunks.push(rest.slice(0, cut));
        rest = rest.slice(cut);
        budget = Math.min(maxChars, budget * WARMUP_BUDGET_GROWTH);
    }
    if (rest !== '')
        chunks.push(rest);
    return chunks;
}
/**
 * Find where to cut so the chunk ends at a sentence, a line or a word.
 * @param text - the remaining text.
 * @param maxChars - the window a chunk fits in.
 * @returns the cut position, at least one character in.
 */
function cutIndex(text, maxChars) {
    const window = text.slice(0, maxChars + 1);
    // The last sentence end that still fits, including its whitespace.
    let sentence = -1;
    for (const match of window.matchAll(SENTENCE_END)) {
        const end = (match.index ?? 0) + match[0].length;
        if (end <= maxChars)
            sentence = end;
    }
    if (sentence > 0)
        return sentence;
    // No sentence fits: break after a line, then after a word, then mid-word.
    const line = window.lastIndexOf('\n');
    if (line > 0)
        return Math.min(line + 1, maxChars);
    const space = window.lastIndexOf(' ');
    if (space > 0)
        return Math.min(space + 1, maxChars);
    return maxChars;
}
//# sourceMappingURL=speech-chunks.js.map