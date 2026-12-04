/**
 * Small HTTP helpers shared by the plugin's Web routes.
 * @module dsh-ru-tts/http
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TtsErrorBody } from './settings.ts';
/** One request body never exceeds 1 MiB. */
export declare const MAX_BODY_BYTES: number;
/** Send a JSON answer that the browser never caches. */
export declare function sendJson(res: ServerResponse, status: number, body: unknown): void;
/** Send a stable error body. */
export declare function sendError(res: ServerResponse, status: number, body: TtsErrorBody): void;
/** Send a binary answer without caching. */
export declare function sendBytes(res: ServerResponse, status: number, contentType: string, bytes: Uint8Array): void;
/**
 * Read one JSON object body under the size limit.
 * @returns the object, or undefined for an absent, oversized, malformed or
 * non-object body.
 */
export declare function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | undefined>;
