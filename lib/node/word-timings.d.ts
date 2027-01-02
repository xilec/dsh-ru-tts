/**
 * Word timings of one synthesis: media seconds plus codepoint ranges of the
 * exact request text the sidecar synthesized.
 *
 * The shape crosses the protocol, the audio cache and the browser painter, so
 * the wire names are converted here once. The sidecar's `done` frame uses
 * `start_char`/`end_char`; a cached sidecar file stores the same values in
 * camelCase. One parser reads both, so no layer has to know which it holds.
 * @module dsh-ru-tts/word-timings
 */
/** One timed word; ranges count Unicode codepoints, not UTF-16 units. */
export interface WordTiming {
    start: number;
    end: number;
    startChar: number;
    endChar: number;
}
/** Everything a painter needs for one take. */
export interface TakeTimings {
    /** Exact text the sidecar received and spoke. */
    text: string;
    words: WordTiming[];
    /** False while more chunks are still being synthesized; absent on final timings. */
    complete?: boolean;
}
/**
 * Snapshot the final progress of one take. The streamed synthesis and the
 * encoded route publish the same shape, including a take that timed no words.
 * @param text - exact prepared text the sidecar synthesized.
 * @param words - cumulative timings of the take, possibly empty.
 * @returns the final update with `complete: true`.
 */
export declare function completeTakeTimings(text: string, words: readonly WordTiming[]): TakeTimings;
/**
 * Parse the `words` array of a sidecar `done` frame.
 *
 * Entries that are malformed, unsorted or overlapping are dropped instead of
 * shifting the rest of the list: the browser paints from this array alone.
 * @param value - raw `words` field of the terminal frame.
 * @returns the accepted timings in reading order.
 */
export declare function parseWordTimings(value: unknown): WordTiming[];
/**
 * Parse a cached timings payload.
 * @param value - parsed JSON of a `.words.json` file.
 * @returns the timings, or null when the payload names no words.
 */
export declare function parseTakeTimings(value: unknown): TakeTimings | null;
/** Serialize timings for the cache sidecar file. */
export declare function serializeTakeTimings(timings: TakeTimings): string;
/**
 * Serialize one newline-delimited update of the timings side channel.
 * @param timings - cumulative timings of the take so far.
 * @param complete - whether the whole take is synthesized.
 * @returns one NDJSON line ending in a newline.
 */
export declare function serializeTakeTimingsLine(timings: TakeTimings, complete: boolean): string;
