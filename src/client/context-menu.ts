/**
 * The read-aloud entry of the `file` context menu.
 *
 * DSH opens one `file` target family from the sidebar tree rows and from the
 * preview's path, so one contribution reaches both surfaces. The resolver stays
 * pure: it only decides which action to show, and the wiring supplies the effect
 * on the document take and the Sidebar.
 * @module dsh-ru-tts/client/context-menu
 */

import { isDocumentPath } from './document-config.ts'

/** Icon key the entry's glyph is registered under. */
export const DOCUMENT_MENU_ICON = 'ru-tts.document'

/** One action the shared menu renders. */
export interface DocumentMenuAction {
  readonly id: string
  readonly label: string
  readonly icon: { readonly key: string }
  run(): void
}

/** The `file` target the shared menu captures. */
export interface DocumentMenuTarget {
  readonly sessionId: string
  /** Absolute or workspace-relative path of the file the menu was opened on. */
  readonly path: string
}

/** What the entry does beyond resolving: the take and the Sidebar navigation. */
export interface DocumentMenuHost {
  /** @returns whether this file owns the active take. */
  isActive(sessionId: string, path: string): boolean
  /** Stop the active take. */
  stop(): void
  /** Open the file in the right Sidebar, revealing it when it is already open. */
  open(sessionId: string, path: string): void
  /** Start a take for the file. */
  start(sessionId: string, path: string): void
}

/** Copy the entry renders. */
export interface DocumentMenuLabels {
  readonly read: string
  readonly stop: string
}

/**
 * Resolve the menu entry for one captured target.
 * @param target - the file the menu was opened on.
 * @param host - the take and the Sidebar navigation.
 * @param labels - localized copy.
 * @returns one action, or none for a file this plugin does not read.
 */
export function documentMenuActions(
  target: DocumentMenuTarget,
  host: DocumentMenuHost,
  labels: DocumentMenuLabels,
): readonly DocumentMenuAction[] {
  if (!isDocumentPath(target.path)) return []
  if (host.isActive(target.sessionId, target.path)) {
    return [{
      id: 'stop',
      label: labels.stop,
      icon: { key: DOCUMENT_MENU_ICON },
      run: () => { host.stop() },
    }]
  }
  return [{
    id: 'read',
    label: labels.read,
    icon: { key: DOCUMENT_MENU_ICON },
    run: () => {
      host.open(target.sessionId, target.path)
      host.start(target.sessionId, target.path)
    },
  }]
}
