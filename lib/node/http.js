/**
 * Small HTTP helpers shared by the plugin's Web routes.
 * @module dsh-ru-tts/http
 */
/** One request body never exceeds 1 MiB. */
export const MAX_BODY_BYTES = 1024 * 1024;
/** Send a JSON answer that the browser never caches. */
export function sendJson(res, status, body) {
    const bytes = Buffer.from(JSON.stringify(body), 'utf8');
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(bytes);
}
/** Send a stable error body. */
export function sendError(res, status, body) {
    sendJson(res, status, body);
}
/** Send a binary answer without caching. */
export function sendBytes(res, status, contentType, bytes) {
    res.statusCode = status;
    res.setHeader('content-type', contentType);
    res.setHeader('cache-control', 'no-store');
    res.end(Buffer.from(bytes));
}
/**
 * Read one JSON object body under the size limit.
 * @returns the object, or undefined for an absent, oversized, malformed or
 * non-object body.
 */
export async function readJsonBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > MAX_BODY_BYTES)
            return undefined;
        chunks.push(bytes);
    }
    if (chunks.length === 0)
        return undefined;
    try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return value !== null && typeof value === 'object' && !Array.isArray(value)
            ? value
            : undefined;
    }
    catch {
        return undefined;
    }
}
//# sourceMappingURL=http.js.map