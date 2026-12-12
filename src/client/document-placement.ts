/**
 * The DSH DOM markers the document surfaces depend on, in one place.
 *
 * None of these are a published API: the right Sidebar and the document preview
 * own them, so a DSH upgrade that renames one breaks a lookup here instead of
 * scattering guesses through the components. The browser suite is the canary.
 * @module dsh-ru-tts/client/document-placement
 */

/** Element of the open right Sidebar for one Session. */
const PANEL_SELECTOR = '[data-sidebar-right-session][data-sidebar-right-open]'

/** Root of one document preview, carrying its state. */
const PREVIEW_ROOT_SELECTOR = '[data-textpreview-state]'

/** Drawn state of a preview showing a text document. */
const TEXT_STATE = 'text'

/** Row the preview's content is drawn in. */
const PREVIEW_CONTENT_SELECTOR = '[data-textpreview-content]'

/**
 * Stacking order of the player card inside the Sidebar panel: above a docked
 * pane (10, 40 when the panel is fullscreen) and below floating panes (60).
 */
export const DOCUMENT_CARD_LAYER = '45'

/**
 * Find the preview a header control sits in.
 * @param anchor - an element inside the preview.
 * @returns the preview's root element, or null outside a preview.
 */
export function previewRootOf(anchor: Element | null): HTMLElement | null {
  const root = anchor?.closest(PREVIEW_ROOT_SELECTOR)
  return root === null || root === undefined ? null : root as HTMLElement
}

/**
 * Find the row a preview draws its document in.
 * @param root - a preview root.
 * @returns the content row of a text preview, or null in any other state.
 */
export function previewContentOf(root: Element | null): HTMLElement | null {
  if (root === null) return null
  const element = root as HTMLElement
  if (element.dataset.textpreviewState !== TEXT_STATE) return null
  const content = element.querySelector(PREVIEW_CONTENT_SELECTOR)
  return content === null ? null : content as HTMLElement
}

/**
 * Find the open right Sidebar panel of one Session.
 * @param sessionId - the Session whose column is wanted.
 * @param scope - document to search; a test passes a stand-in.
 * @returns the panel, or null while the column is closed or another panel covers it.
 */
export function openPanelOf(sessionId: string, scope: ParentNode = document): HTMLElement | null {
  for (const panel of scope.querySelectorAll<HTMLElement>(PANEL_SELECTOR)) {
    if (panel.dataset.sidebarRightSession !== sessionId) continue
    if (panel.getAttribute('data-sidebar-right-open') === 'false') continue
    if (panel.closest('[hidden]') !== null) continue
    return panel
  }
  return null
}

/**
 * @param cardHeight - measured height of the player card in CSS pixels.
 * @returns the panel padding that keeps every pane's content above the card.
 */
export function clearancePadding(cardHeight: number): string {
  return Number.isFinite(cardHeight) && cardHeight > 0 ? `${Math.ceil(cardHeight)}px` : ''
}
