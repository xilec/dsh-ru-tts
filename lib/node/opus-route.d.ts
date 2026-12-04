/**
 * `POST /api/ru-tts/stream-opus`: the encoded counterpart of the PCM stream.
 *
 * The Host starts one ffmpeg encoder for the take, pipes the engine's PCM into
 * it and forwards the growing WebM file to the browser as soon as bytes arrive.
 * Nothing is stored: a take lives only in the response and in the player that
 * consumes it. A disconnect cancels both the encoder and the sidecar job.
 * @module dsh-ru-tts/opus-route
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { OpusEncoderLike } from './opus-stream.ts';
import type { TtsSettings } from './settings.ts';
import type { StreamEngineDeps } from './tts.ts';
/** Injection seam: tests can replace ffmpeg with an in-memory encoder. */
export interface OpusStreamDeps extends StreamEngineDeps {
    encoderFactory?: ((binary: string, sampleRate: number) => OpusEncoderLike) | undefined;
}
/**
 * Build the Opus route handler.
 * @param settings - live settings snapshot provider.
 * @param deps - optional client and encoder overrides.
 * @returns the Web route handler.
 */
export declare function createOpusStreamHandler(settings: () => TtsSettings, deps?: OpusStreamDeps): (req: IncomingMessage, res: ServerResponse) => void;
