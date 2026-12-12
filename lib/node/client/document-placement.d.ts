/**
 * The DSH DOM markers the document surfaces depend on, in one place.
 *
 * None of these are a published API: the right Sidebar and the document preview
 * own them, so a DSH upgrade that renames one breaks a lookup here instead of
 * scattering guesses through the components. The browser suite is the canary.
 * @module dsh-ru-tts/client/document-placement
 */
/**
 * Stacking order of the player card inside the Sidebar panel: above a docked
 * pane (10, 40 when the panel is fullscreen) and below floating panes (60).
 */
export declare const DOCUMENT_CARD_LAYER = "45";
/**
 * Find the preview a header control sits in.
 * @param anchor - an element inside the preview.
 * @returns the preview's root element, or null outside a preview.
 */
export declare function previewRootOf(anchor: Element | null): HTMLElement | null;
/**
 * Find the row a preview draws its document in.
 * @param root - a preview root.
 * @returns the content row of a text preview, or null in any other state.
 */
export declare function previewContentOf(root: Element | null): HTMLElement | null;
/**
 * Find the open right Sidebar panel of one Session.
 * @param sessionId - the Session whose column is wanted.
 * @param scope - document to search; a test passes a stand-in.
 * @returns the panel, or null while the column is closed or another panel covers it.
 */
export declare function openPanelOf(sessionId: string, scope?: ParentNode): HTMLElement | null;
/**
 * @param cardHeight - measured height of the player card in CSS pixels.
 * @returns the panel padding that keeps every pane's content above the card.
 */
export declare function clearancePadding(cardHeight: number): string;
