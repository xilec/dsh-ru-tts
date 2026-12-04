/**
 * Small HTTP helpers shared by the plugin's Web routes.
 * @module dsh-ru-tts/http
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { TtsErrorBody } from './settings.ts'

/** One request body never exceeds 1 MiB. */
export const MAX_BODY_BYTES = 1024 * 1024

/** Send a JSON answer that the browser never caches. */
export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const bytes = Buffer.from(JSON.stringify(body), 'utf8')
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(bytes)
}

/** Send a stable error body. */
export function sendError(res: ServerResponse, status: number, body: TtsErrorBody): void {
  sendJson(res, status, body)
}

/** Send a binary answer without caching. */
export function sendBytes(res: ServerResponse, status: number, contentType: string, bytes: Uint8Array): void {
  res.statusCode = status
  res.setHeader('content-type', contentType)
  res.setHeader('cache-control', 'no-store')
  res.end(Buffer.from(bytes))
}

/**
 * Read one JSON object body under the size limit.
 * @returns the object, or undefined for an absent, oversized, malformed or
 * non-object body.
 */
export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += bytes.length
    if (size > MAX_BODY_BYTES) return undefined
    chunks.push(bytes)
  }
  if (chunks.length === 0) return undefined
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined
  } catch {
    return undefined
  }
}
