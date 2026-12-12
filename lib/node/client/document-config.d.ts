/**
 * Which files the read-aloud surfaces accept and how one is named.
 *
 * Everything here is pure so the menu resolver, the corner control and the
 * tests agree on one definition of "a document".
 * @module dsh-ru-tts/client/document-config
 */
import type { SpeechTextFormat } from '../settings.ts';
/** @returns the last path segment of a `/`- or `\`-separated path. */
export declare function fileNameOf(path: string): string;
/** @returns the title the player shows for one document. */
export declare function documentTitle(path: string): string;
/** @returns true when the path names a document the read-aloud surfaces accept. */
export declare function isDocumentPath(path: string): boolean;
/**
 * @param path - the file's path.
 * @returns the request format for the whole file: Markdown only where markup exists.
 */
export declare function documentFormat(path: string): SpeechTextFormat;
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
export declare function documentAddress(sessionId: string, path: string): string;
/**
 * Compare the spellings two DSH surfaces use for one file: the preview header
 * carries the Host's absolute path, while a tree row may carry the path under
 * the workspace root instead.
 * @param left - one spelling.
 * @param right - the other spelling.
 * @returns whether they name the same document.
 */
export declare function sameDocumentPath(left: string, right: string): boolean;
