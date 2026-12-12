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
/**
 * Split one speech text into request-sized chunks.
 * @param text - prepared, speakable text.
 * @param maxChars - character budget for one sidecar request.
 * @returns chunks whose concatenation is the input, empty for empty input.
 */
export declare function chunkSpeech(text: string, maxChars?: number): string[];
