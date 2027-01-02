/**
 * `POST /api/ru-tts/word-timings`: the side channel of one encoded take.
 *
 * The Opus response body must stay a pure media stream, so the word timings of
 * the same take travel on their own answer. The route derives the same cache
 * key as the encoded route, answers from the stored sidecar file on a hit, and
 * otherwise subscribes to the in-flight synthesis of that key instead of
 * starting a second one. The answer is newline-delimited JSON: partial updates
 * carry `complete: false` as chunks finish, the last line carries
 * `complete: true`. A request with nothing to wait for answers `204`, which
 * tells the browser to mark the first word.
 * @module dsh-ru-tts/word-timings-route
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { InFlightTakes } from './inflight-takes.ts';
import type { SharedOpusTake } from './opus-route.ts';
import type { TtsSettings } from './settings.ts';
import type { TakeTimings } from './word-timings.ts';
/** Content type of the timings update stream. */
export declare const WORD_TIMINGS_CONTENT_TYPE = "application/x-ndjson; charset=utf-8";
/** Cache surface the side channel needs; tests inject an in-memory double. */
export interface WordTimingsCache {
    getTimings(key: string): Promise<TakeTimings | null>;
}
/** Injection seams for tests. */
export interface WordTimingsDeps {
    cache?: WordTimingsCache | undefined;
    takes?: InFlightTakes<SharedOpusTake, TakeTimings> | undefined;
}
/**
 * Build the timings handler for one Host process.
 * @param settings - one consistent settings snapshot per request.
 * @param deps - cache and in-flight table shared with the encoded route.
 * @returns the `node:http` handler.
 */
export declare function createWordTimingsHandler(settings: () => TtsSettings, deps?: WordTimingsDeps): (req: IncomingMessage, res: ServerResponse) => void;
