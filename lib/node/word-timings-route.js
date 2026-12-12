/**
 * `POST /api/ru-tts/word-timings`: the side channel of one encoded take.
 *
 * The Opus response body must stay a pure media stream, so the word timings of
 * the same take travel on their own answer. The route derives the same cache
 * key as the encoded route, answers from the stored sidecar file on a hit, and
 * otherwise waits for the in-flight synthesis of that key instead of starting
 * a second one. A request with nothing to wait for answers `204`, which tells
 * the browser to keep the jump behaviour.
 * @module dsh-ru-tts/word-timings-route
 */
import { AudioCache } from "./audio-cache.js";
import { readJsonBody, sendError, sendJson } from "./http.js";
import { InFlightTakes } from "./inflight-takes.js";
import { takeKeyFor } from "./take-key.js";
import { resolveEngineConfig } from "./tts.js";
/** Answer that no timings exist for this take. */
function sendNoTimings(res) {
    if (res.writableEnded || res.destroyed)
        return;
    res.statusCode = 204;
    res.setHeader('cache-control', 'no-store');
    res.end();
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
            const text = body.text;
            if (typeof text !== 'string' || text.trim() === '') {
                sendError(res, 400, { error: { code: 'bad-request', message: 'A non-empty `text` string is required.' } });
                return;
            }
            const request = {
                text,
                ...(typeof body.voice === 'string' && body.voice.trim() !== ''
                    ? { voice: body.voice.trim() }
                    : {}),
                ...(typeof body.model === 'string' && body.model.trim() !== ''
                    ? { model: body.model.trim() }
                    : {}),
            };
            const take = await takeKeyFor(resolveEngineConfig(settings()), request);
            if (take === null) {
                sendNoTimings(res);
                return;
            }
            const stored = await cache.getTimings(take.key);
            if (stored !== null) {
                sendJson(res, 200, stored);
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
            try {
                let completed;
                try {
                    completed = await shared.value;
                }
                catch {
                    // Only a failed synthesis means "no timings"; anything else is a bug.
                    sendNoTimings(res);
                    return;
                }
                const timings = completed.timings ?? await cache.getTimings(take.key);
                if (res.destroyed || res.writableEnded)
                    return;
                if (timings === null)
                    sendNoTimings(res);
                else
                    sendJson(res, 200, timings);
            }
            finally {
                release();
            }
        })().catch(() => {
            // An unexpected failure must not look like a take without timings.
            if (res.writableEnded || res.destroyed)
                return;
            sendError(res, 500, {
                error: { code: 'internal', message: 'Word timings are unavailable.' },
            });
        });
    };
}
//# sourceMappingURL=word-timings-route.js.map