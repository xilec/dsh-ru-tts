/**
 * Turn a workspace file and a text selection into the text one take speaks.
 *
 * The workspace read is the Session-authorized `workspaceFiles.read` face, so
 * the plugin owns no file-reading route and no path validation of its own. The
 * reader pages the file instead of asking for it whole, sending only an offset
 * so the page size stays the Host's choice (it refuses a read that names a
 * larger page than its own cap); the take is bounded by the document budget.
 * @module dsh-ru-tts/client/document-text
 */
import { DOCUMENT_MAX_CHARS } from "../settings.js";
/** A document's text that could not be read; the player shows its message. */
export class DocumentError extends Error {
    constructor(message) {
        super(message);
        this.name = 'DocumentError';
    }
}
/**
 * Read a whole document through the workspace face, page by page.
 * @param files - the Session's workspace files face.
 * @param sessionId - the Session whose workspace holds the file.
 * @param path - absolute path of the file.
 * @param signal - aborts the read when the take is replaced or stopped.
 * @returns the file's text, cut at the document budget.
 */
export async function readDocumentText(files, sessionId, path, signal) {
    const pages = [];
    let length = 0;
    let offset = 1;
    let atEnd = false;
    while (length < DOCUMENT_MAX_CHARS) {
        signal.throwIfAborted();
        const result = await files.read(sessionId, path, { offset }, signal);
        if (!result.ok) {
            throw new DocumentError(`${result.error.code}: ${result.error.message}`);
        }
        const page = result.value;
        if (page.lines <= 0) {
            atEnd = true;
            break;
        }
        pages.push(page.text);
        length += page.text.length + 1;
        if (page.eof) {
            atEnd = true;
            break;
        }
        offset += page.lines;
    }
    const joined = pages.join('\n');
    const text = joined.length > DOCUMENT_MAX_CHARS ? joined.slice(0, DOCUMENT_MAX_CHARS) : joined;
    return { text, truncated: !atEnd || text.length < joined.length };
}
/**
 * Read the part of the document the user selected.
 * @param content - the preview's content row; a selection outside it is ignored.
 * @param selection - the current document selection, or null.
 * @returns the selected text, or null when the selection is empty or elsewhere.
 */
export function selectionTextOf(content, selection) {
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0)
        return null;
    const range = selection.getRangeAt(0);
    if (!content.contains(range.commonAncestorContainer))
        return null;
    const text = range.toString().trim();
    return text === '' ? null : text;
}
//# sourceMappingURL=document-text.js.map