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
import { AudioCache } from "./audio-cache.js";
import { readJsonBody, sendError } from "./http.js";
import { InFlightTakes } from "./inflight-takes.js";
import { takeKeyFor } from "./take-key.js";
import { readSynthesisRequest, resolveEngineConfig, statusFor, TtsError } from "./tts.js";
import { parseTakeTimings, serializeTakeTimingsLine } from "./word-timings.js";
/** Content type of the timings update stream. */
export const WORD_TIMINGS_CONTENT_TYPE = 'application/x-ndjson; charset=utf-8';
/** Answer that no timings exist for this take. */
function sendNoTimings(res) {
    if (res.writableEnded || res.destroyed)
        return;
    res.statusCode = 204;
    res.setHeader('cache-control', 'no-store');
    res.end();
}
/** Open the NDJSON answer; false when the response can no longer take bytes. */
function beginTimingsStream(res) {
    if (res.destroyed || res.writableEnded)
        return false;
    res.statusCode = 200;
    res.setHeader('content-type', WORD_TIMINGS_CONTENT_TYPE);
    res.setHeader('cache-control', 'no-store');
    return true;
}
/** Write one update line, returning whether the stream can take more. */
function writeTimings(res, timings, complete) {
    if (res.destroyed || res.writableEnded)
        return false;
    res.write(serializeTakeTimingsLine(timings, complete));
    return true;
}
/**
 * Build the timings handler for one Host process.
 * @param settings - one consistent settings snapshot per request.
 * @param deps - cache and in-flight table shared with the encoded route.
 * @returns the `node:http` handler.
 */
export function createWordTimingsHandler(settings, deps = {}) {
    const cache = deps.cache ?? new AudioCache();
    const takes = deps.takes ?? new InFlightTakes();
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
            let request;
            try {
                // The same parser the encoded route uses: the take key must agree.
                request = readSynthesisRequest(body);
            }
            catch (error) {
                const problem = error instanceof TtsError
                    ? error
                    : new TtsError('bad-request', error instanceof Error ? error.message : String(error), error);
                sendError(res, statusFor(problem.code), { error: { code: problem.code, message: problem.message } });
                return;
            }
            const take = await takeKeyFor(resolveEngineConfig(settings()), request);
            if (take === null) {
                sendNoTimings(res);
                return;
            }
            const stored = await cache.getTimings(take.key);
            if (stored !== null) {
                if (!beginTimingsStream(res))
                    return;
                writeTimings(res, stored, true);
                res.end();
                return;
            }
            const shared = takes.subscribe(take.key);
            if (shared === null) {
                sendNoTimings(res);
                return;
            }
            let released = false;
            const release = () => {
                if (released)
                    return;
                released = true;
                shared.release();
            };
            res.on('close', () => { if (!res.writableEnded)
                release(); });
            let opened = false;
            let finished = false;
            let unsubscribe = null;
            /** Stop listening before the final line is written. */
            const stopProgress = () => {
                finished = true;
                const stop = unsubscribe;
                unsubscribe = null;
                stop?.();
            };
            /** Write the single final line and close the stream. */
            const writeFinal = (timings) => {
                stopProgress();
                if (!opened) {
                    if (!beginTimingsStream(res))
                        return;
                    opened = true;
                }
                writeTimings(res, timings, true);
                if (!res.writableEnded && !res.destroyed)
                    res.end();
            };
            try {
                const stop = shared.onProgress((value) => {
                    if (finished || res.writableEnded || res.destroyed)
                        return;
                    const timings = parseTakeTimings(value);
                    if (timings === null)
                        return;
                    if (!opened) {
                        if (!beginTimingsStream(res))
                            return;
                        opened = true;
                    }
                    if (value.complete === true) {
                        writeFinal(timings);
                        return;
                    }
                    writeTimings(res, timings, false);
                });
                // A synchronous final update completes the stream inside onProgress,
                // before the handle returns; stop it directly instead of storing it.
                if (finished)
                    stop();
                else
                    unsubscribe = stop;
                let completed;
                try {
                    completed = await shared.value;
                }
                catch {
                    // Only a failed synthesis means "no timings" before any line; after
                    // a partial line the stream ends without claiming completeness.
                    stopProgress();
                    if (!opened)
                        sendNoTimings(res);
                    else if (!res.writableEnded && !res.destroyed)
                        res.end();
                    return;
                }
                if (res.destroyed || res.writableEnded)
                    return;
                if (!opened) {
                    const timings = completed.timings ?? await cache.getTimings(take.key);
                    if (res.destroyed || res.writableEnded)
                        return;
                    if (timings === null) {
                        sendNoTimings(res);
                        return;
                    }
                    writeFinal(timings);
                    return;
                }
                // A leader that never published its final update still completes the
                // stream from the shared take; without final timings the partial
                // stream ends without a complete line.
                if (!finished && completed.timings !== null) {
                    writeFinal(completed.timings);
                    return;
                }
                stopProgress();
                if (!res.writableEnded && !res.destroyed)
                    res.end();
            }
            finally {
                stopProgress();
                release();
            }
        })().catch(() => {
            // An unexpected failure must not look like a take without timings.
            if (res.writableEnded || res.destroyed)
                return;
            if (res.headersSent)
                res.destroy();
            else {
                sendError(res, 500, {
                    error: { code: 'internal', message: 'Word timings are unavailable.' },
                });
            }
        });
    };
}
//# sourceMappingURL=word-timings-route.js.map