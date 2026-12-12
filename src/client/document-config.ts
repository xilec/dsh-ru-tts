/**
 * Which files the read-aloud surfaces accept and how one is named.
 *
 * Everything here is pure so the menu resolver, the corner control and the
 * tests agree on one definition of "a document".
 * @module dsh-ru-tts/client/document-config
 */

import type { SpeechTextFormat } from '../settings.ts'

/** Suffix of a Markdown document, lowercased. */
const MARKDOWN_SUFFIX = '.md'

/** Suffix of a plain-text document, lowercased. */
const TEXT_SUFFIX = '.txt'

/** @returns the last path segment of a `/`- or `\`-separated path. */
export function fileNameOf(path: string): string {
  const trimmed = path.replace(/[/\\]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return cut < 0 ? trimmed : trimmed.slice(cut + 1)
}

/** @returns the title the player shows for one document. */
export function documentTitle(path: string): string {
  return fileNameOf(path)
}

/** @returns true when the path names a document the read-aloud surfaces accept. */
export function isDocumentPath(path: string): boolean {
  const name = fileNameOf(path).toLowerCase()
  return name.endsWith(MARKDOWN_SUFFIX) || name.endsWith(TEXT_SUFFIX)
}

/**
 * @param path - the file's path.
 * @returns the request format for the whole file: Markdown only where markup exists.
 */
export function documentFormat(path: string): SpeechTextFormat {
  return fileNameOf(path).toLowerCase().endsWith(MARKDOWN_SUFFIX) ? 'markdown' : 'text'
}

/** Component-encode one address segment, keeping a drive colon literal. */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%3A/gi, ':')
}

/**
 * Build the Sidebar resource address of one file.
 *
 * The DSH resource layer names a Session file as
 * `dsh-resource://file/session/<id>/<path>` and resolves the path against the
 * Session's workspace root, so an absolute path keeps its empty first segment.
 * This is the grammar of `sessionFileAddress` in `@deepseek-ai/dsh-util-workspace-path`;
 * the bundle purity gate forbids that value import, so the encoding lives here
 * and must follow the upstream helper when it changes.
 * @param sessionId - the Session whose workspace resolves the path.
 * @param path - absolute or workspace-relative `/`-separated path.
 * @returns the address the right Sidebar opens.
 */
export function documentAddress(sessionId: string, path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  const encoded = normalized.split('/').map(encodeSegment).join('/')
  return `dsh-resource://file/session/${encodeSegment(sessionId)}/${encoded}`
}

/**
 * Compare the spellings two DSH surfaces use for one file: the preview header
 * carries the Host's absolute path, while a tree row may carry the path under
 * the workspace root instead.
 * @param left - one spelling.
 * @param right - the other spelling.
 * @returns whether they name the same document.
 */
export function sameDocumentPath(left: string, right: string): boolean {
  const normalize = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')
  const a = normalize(left)
  const b = normalize(right)
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
}
