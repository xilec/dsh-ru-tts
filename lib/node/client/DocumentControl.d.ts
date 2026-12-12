/**
 * Read-aloud entry over one document.
 *
 * The preview header's action list is the only seat that knows both the file's
 * Host path and its Session, and it is mounted per open preview. Its occupant
 * renders nothing visible: it resolves the preview's content row from its own
 * node and portals the corner control there, above the document's first line.
 * @module dsh-ru-tts/client/DocumentControl
 */
import type { ReactNode } from 'react';
import type { RuTtsLocaleKey } from './locales.ts';
/**
 * Props the preview's header list passes.
 *
 * The slot is declared by DSH's document preview, which this package does not
 * build against, so the shape is stated here and checked by the browser suite.
 */
export interface DocumentActionsProps {
    /** Absolute path of the previewed file in its execution environment. */
    readonly absolutePath: string;
    /** Session the preview belongs to. */
    readonly sessionId: string;
    /** Localized copy. */
    readonly t: (key: RuTtsLocaleKey) => string;
}
/**
 * Render the corner control over one document.
 * @param props - the previewed file, its Session and copy.
 * @returns the invisible sensor plus the portalled control, or the sensor alone.
 */
export declare function DocumentControl({ absolutePath, sessionId, t }: DocumentActionsProps): ReactNode;
