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
/** Warm-up budget of the first streamed request, so early words arrive fast. */
export declare const WARMUP_MAX_CHARS = 120;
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
export declare function chunkSpeech(text: string, maxChars?: number, firstMaxChars?: number): string[];
