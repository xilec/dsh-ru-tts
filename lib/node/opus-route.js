/**
 * `POST /api/ru-tts/stream-opus`: the encoded counterpart of the PCM stream.
 *
 * The Host starts one ffmpeg encoder for the take, pipes the engine's PCM into
 * it and forwards the growing WebM file to the browser as soon as bytes arrive.
 * Nothing is stored: a take lives only in the response and in the player that
 * consumes it. A disconnect cancels both the encoder and the sidecar job.
 * @module dsh-ru-tts/opus-route
 */
import { readJsonBody, sendError } from "./http.js";
import { OPUS_CONTENT_TYPE, OpusEncoder } from "./opus-stream.js";
import { engineDescription, resolveEngineConfig, statusFor, synthesizeSpeechStream, TtsError, } from "./tts.js";
/**
 * Build the Opus route handler.
 * @param settings - live settings snapshot provider.
 * @param deps - optional client and encoder overrides.
 * @returns the Web route handler.
 */
export function createOpusStreamHandler(settings, deps = {}) {
    return (req, res) => {
        if (req.method !== 'POST') {
            sendError(res, 405, { error: { code: 'bad-request', message: 'POST only.' } });
            return;
        }
        void (async () => {
            const body = await readJsonBody(req);
            if (body === undefined) {
                sendError(res, 400, { error: { code: 'bad-request', message: 'Request body is not a JSON object.' } });
                return;
            }
            const text = body.text;
            if (typeof text !== 'string' || text.trim() === '') {
                sendError(res, 400, { error: { code: 'bad-request', message: 'A non-empty `text` string is required.' } });
                return;
            }
            const engine = resolveEngineConfig(settings());
            const controller = new AbortController();
            const factory = deps.encoderFactory ?? ((binary, rate) => new OpusEncoder(binary, rate));
            let encoder = null;
            let started = false;
            let encoderFailure = null;
            const begin = (sampleRate) => {
                if (started)
                    return;
                started = true;
                res.statusCode = 200;
                res.setHeader('content-type', OPUS_CONTENT_TYPE);
                res.setHeader('x-sample-rate', String(sampleRate));
                res.setHeader('cache-control', 'no-store');
            };
            // The client may leave mid-synthesis: stop the encoder and the sidecar
            // job rather than writing into a dead socket.
            res.on('close', () => {
                if (res.writableEnded)
                    return;
                controller.abort();
                encoder?.kill();
            });
            try {
                const described = await engineDescription(engine, deps);
                if (described.ffmpegPath === null) {
                    throw new TtsError('encoder-missing', 'ffmpeg is not available to the speech sidecar, so encoded playback cannot start.');
                }
                const sampleRate = described.sampleRate;
                if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
                    throw new TtsError('engine-failed', 'The engine reported no valid sample rate.');
                }
                encoder = factory(described.ffmpegPath, sampleRate);
                const active = encoder;
                const out = active.stdout;
                out.on('data', (chunk) => {
                    if (controller.signal.aborted || res.destroyed)
                        return;
                    begin(sampleRate);
                    if (!res.write(chunk))
                        out.pause?.();
                });
                const resume = () => { out.resume?.(); };
                res.on('drain', resume);
                await synthesizeSpeechStream(engine, { text, voice: typeof body.voice === 'string' ? body.voice : undefined, model: typeof body.model === 'string' ? body.model : undefined }, (chunk) => {
                    if (controller.signal.aborted)
                        return;
                    try {
                        active.write(chunk);
                    }
                    catch (error) {
                        encoderFailure = error instanceof Error ? error.message : String(error);
                        controller.abort();
                    }
                }, { ...deps, signal: controller.signal });
                res.removeListener('drain', resume);
                active.end();
                const code = await active.waitForExit();
                if (code !== 0 && !controller.signal.aborted) {
                    throw new TtsError('encoder-failed', active.diagnostics || `ffmpeg exited with code ${String(code)} before the stream ended.`);
                }
                begin(sampleRate);
                res.end();
            }
            catch (error) {
                encoder?.kill();
                const problem = error instanceof TtsError
                    ? error
                    : new TtsError('engine-failed', error instanceof Error ? error.message : String(error), error);
                const failure = encoderFailure === null
                    ? problem
                    : new TtsError('encoder-failed', encoderFailure);
                if (!started && !res.writableEnded && !res.destroyed && !controller.signal.aborted) {
                    const payload = { error: { code: failure.code, message: failure.message } };
                    sendError(res, statusFor(failure.code), payload);
                    return;
                }
                if (!res.writableEnded && !res.destroyed)
                    res.destroy();
            }
            finally {
                if (controller.signal.aborted)
                    encoder?.kill();
            }
        })();
    };
}
//# sourceMappingURL=opus-route.js.map