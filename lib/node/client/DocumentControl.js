import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Read-aloud entry over one document.
 *
 * The preview header's action list is the only seat that knows both the file's
 * Host path and its Session, and it is mounted per open preview. Its occupant
 * renders nothing visible: it resolves the preview's content row from its own
 * node and portals the corner control there, above the document's first line.
 * @module dsh-ru-tts/client/DocumentControl
 */
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconSpeakerOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { openPanelOf, previewContentOf, previewRootOf } from "./document-placement.js";
import { documentSpeech, documentTakeRunning } from "./document-speech.js";
import { selectionTextOf } from "./document-text.js";
import { isDocumentPath, sameDocumentPath } from "./document-config.js";
/**
 * Render the corner control over one document.
 * @param props - the previewed file, its Session and copy.
 * @returns the invisible sensor plus the portalled control, or the sensor alone.
 */
export function DocumentControl({ absolutePath, sessionId, t }) {
    const state = useSyncExternalStore(documentSpeech.subscribe, documentSpeech.getState, documentSpeech.getState);
    const anchorRef = useRef(null);
    const [content, setContent] = useState(null);
    const selectionRef = useRef(null);
    useLayoutEffect(() => {
        const root = previewRootOf(anchorRef.current);
        if (root === null)
            return undefined;
        const sync = () => {
            setContent(current => {
                const next = previewContentOf(root);
                return current === next ? current : next;
            });
        };
        sync();
        // The preview swaps its body and its state as the file loads and as the
        // renderer changes; both land on the root this sensor lives in.
        const observer = new MutationObserver(sync);
        observer.observe(root, {
            attributes: true,
            attributeFilter: ['data-textpreview-state'],
            childList: true,
            subtree: true,
        });
        return () => { observer.disconnect(); };
    }, []);
    const document = state.document;
    // A stopped take keeps its card; the corner control offers the start again.
    const active = document !== null
        && document.sessionId === sessionId
        && sameDocumentPath(document.path, absolutePath)
        && documentTakeRunning(state);
    const rememberSelection = useCallback(() => {
        selectionRef.current = content === null ? null : selectionTextOf(content, window.getSelection());
    }, [content]);
    const activate = useCallback(() => {
        if (documentSpeech.isActive(sessionId, absolutePath)) {
            documentSpeech.stop();
            return;
        }
        // The player lives in the right Sidebar's panel; a preview drawn in a
        // floating pane has no panel to host it, and a take there would be audio
        // without a surface. The context menu asks the Sidebar for a pane first.
        if (openPanelOf(sessionId) === null)
            return;
        const selection = selectionRef.current;
        selectionRef.current = null;
        void documentSpeech.start({
            sessionId,
            path: absolutePath,
            ...(selection === null ? {} : { selection }),
        });
    }, [absolutePath, sessionId]);
    const sensor = (_jsx("span", { ref: anchorRef, className: "ru-tts-docSensor", "data-ru-tts-document": absolutePath, "aria-hidden": "true" }));
    // Only a readable document gets a control; every other preview keeps the bare
    // sensor. The sensor stays mounted in both cases: the player card finds its
    // preview through it, so making it conditional would detach a live take.
    if (!isDocumentPath(absolutePath) || content === null)
        return sensor;
    const label = t(active ? 'docStop' : 'docRead');
    return (_jsxs(_Fragment, { children: [sensor, createPortal(_jsx("button", { type: "button", className: "ru-tts-docControl", "data-ru-tts-doc-control": "", "data-active": String(active), "aria-label": label, "aria-pressed": active, title: label, onPointerDown: rememberSelection, onClick: activate, children: active ? _jsx(IconStopFillRegular, { size: 14 }) : _jsx(IconSpeakerOutlineRegular, { size: 14 }) }), content)] }));
}
//# sourceMappingURL=DocumentControl.js.map