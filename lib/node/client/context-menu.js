/**
 * The read-aloud entry of the `file` context menu.
 *
 * DSH opens one `file` target family from the sidebar tree rows and from the
 * preview's path, so one contribution reaches both surfaces. The resolver stays
 * pure: it only decides which action to show, and the wiring supplies the effect
 * on the document take and the Sidebar.
 * @module dsh-ru-tts/client/context-menu
 */
import { isDocumentPath } from "./document-config.js";
/** Icon key the entry's glyph is registered under. */
export const DOCUMENT_MENU_ICON = 'ru-tts.document';
/**
 * Resolve the menu entry for one captured target.
 * @param target - the file the menu was opened on.
 * @param host - the take and the Sidebar navigation.
 * @param labels - localized copy.
 * @returns one action, or none for a file this plugin does not read.
 */
export function documentMenuActions(target, host, labels) {
    if (!isDocumentPath(target.path))
        return [];
    if (host.isActive(target.sessionId, target.path)) {
        return [{
                id: 'stop',
                label: labels.stop,
                icon: { key: DOCUMENT_MENU_ICON },
                run: () => { host.stop(); },
            }];
    }
    return [{
            id: 'read',
            label: labels.read,
            icon: { key: DOCUMENT_MENU_ICON },
            run: () => {
                host.open(target.sessionId, target.path);
                host.start(target.sessionId, target.path);
            },
        }];
}
//# sourceMappingURL=context-menu.js.map