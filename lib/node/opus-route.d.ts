/**
 * `POST /api/ru-tts/stream-opus`: the encoded counterpart of the PCM stream.
 *
 * The Host starts one ffmpeg encoder per miss, pipes the engine's PCM into it
 * and forwards the growing WebM body to the browser as soon as bytes arrive.
 * A complete take is stored under a content key so a later replay can be
 * served without synthesis. Identical in-flight requests join one synthesis,
 * cancelled only when its last subscriber leaves.
 * @module dsh-ru-tts/opus-route
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CacheLimits } from './audio-cache.ts';
import { InFlightTakes } from './inflight-takes.ts';
import type { OpusEncoderLike } from './opus-stream.ts';
import type { TtsSettings } from './settings.ts';
import type { StreamEngineDeps } from './tts.ts';
import type { TakeTimings } from './word-timings.ts';
/** One completed take shared by every subscriber to a key. */
export interface SharedOpusTake {
    sampleRate: number;
    data: Buffer;
    /** Word timings of the same synthesis; null when the engine reported none. */
    timings: TakeTimings | null;
}
/** Cache surface the route needs; tests inject an in-memory double. */
export interface OpusCacheStore {
    get(key: string): Promise<Buffer | null>;
    put(key: string, data: Uint8Array): Promise<void>;
    getTimings(key: string): Promise<TakeTimings | null>;
    putTimings(key: string, timings: TakeTimings): Promise<void>;
    applyRetention(maxBytes: number, maxAgeDays: number): Promise<void>;
}
/** Injection seams for archive and cache behavior. */
export interface OpusStreamDeps extends StreamEngineDeps {
    encoderFactory?: ((binary: string, sampleRate: number) => OpusEncoderLike) | undefined;
    cache?: OpusCacheStore | undefined;
    takes?: InFlightTakes<SharedOpusTake, TakeTimings> | undefined;
    limits?: (() => CacheLimits) | undefined;
}
/**
 * Build the Opus route handler.
 * @param settings - live settings snapshot provider.
 * @param deps - optional client, encoder and cache overrides.
 * @returns the Web route handler.
 */
export declare function createOpusStreamHandler(settings: () => TtsSettings, deps?: OpusStreamDeps): (req: IncomingMessage, res: ServerResponse) => void;
