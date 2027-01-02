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
  start: number
  end: number
  startChar: number
  endChar: number
}

/** Everything a painter needs for one take. */
export interface TakeTimings {
  /** Exact text the sidecar received and spoke. */
  text: string
  words: WordTiming[]
  /** False while more chunks are still being synthesized; absent on final timings. */
  complete?: boolean
}

/**
 * Snapshot the final progress of one take. The streamed synthesis and the
 * encoded route publish the same shape, including a take that timed no words.
 * @param text - exact prepared text the sidecar synthesized.
 * @param words - cumulative timings of the take, possibly empty.
 * @returns the final update with `complete: true`.
 */
export function completeTakeTimings(text: string, words: readonly WordTiming[]): TakeTimings {
  return { text, words: [...words], complete: true }
}

/** Narrow one entry from the wire or from a cache file. */
function toWordTiming(value: unknown): WordTiming | null {
  if (value === null || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const start = record.start
  const end = record.end
  const startChar = record.start_char ?? record.startChar
  const endChar = record.end_char ?? record.endChar
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0) return null
  if (typeof end !== 'number' || !Number.isFinite(end) || end <= start) return null
  if (typeof startChar !== 'number' || !Number.isInteger(startChar) || startChar < 0) return null
  if (typeof endChar !== 'number' || !Number.isInteger(endChar) || endChar <= startChar) return null
  return { start, end, startChar, endChar }
}

/**
 * Parse the `words` array of a sidecar `done` frame.
 *
 * Entries that are malformed, unsorted or overlapping are dropped instead of
 * shifting the rest of the list: the browser paints from this array alone.
 * @param value - raw `words` field of the terminal frame.
 * @returns the accepted timings in reading order.
 */
export function parseWordTimings(value: unknown): WordTiming[] {
  if (!Array.isArray(value)) return []
  const words: WordTiming[] = []
  let lastEnd = 0
  let lastStart = -1
  for (const item of value) {
    const word = toWordTiming(item)
    if (word === null || word.startChar < lastEnd || word.start < lastStart) continue
    words.push(word)
    lastEnd = word.endChar
    lastStart = word.start
  }
  return words
}

/**
 * Parse a cached timings payload.
 * @param value - parsed JSON of a `.words.json` file.
 * @returns the timings, or null when the payload names no words.
 */
export function parseTakeTimings(value: unknown): TakeTimings | null {
  if (value === null || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.text !== 'string') return null
  const length = [...record.text].length
  const words: WordTiming[] = []
  let lastEnd = 0
  let lastStart = -1
  for (const item of Array.isArray(record.words) ? record.words : []) {
    const word = toWordTiming(item)
    if (word === null || word.endChar > length) continue
    if (word.startChar < lastEnd || word.start < lastStart) continue
    words.push(word)
    lastEnd = word.endChar
    lastStart = word.start
  }
  if (words.length === 0) return null
  const timings: TakeTimings = { text: record.text, words }
  // Only a partial update is flagged; final payloads keep the old shape.
  if (record.complete === false) timings.complete = false
  return timings
}

/** Serialize timings for the cache sidecar file. */
export function serializeTakeTimings(timings: TakeTimings): string {
  return JSON.stringify({ text: timings.text, words: timings.words })
}

/**
 * Serialize one newline-delimited update of the timings side channel.
 * @param timings - cumulative timings of the take so far.
 * @param complete - whether the whole take is synthesized.
 * @returns one NDJSON line ending in a newline.
 */
export function serializeTakeTimingsLine(timings: TakeTimings, complete: boolean): string {
  return `${JSON.stringify({ text: timings.text, words: timings.words, complete })}\n`
}
