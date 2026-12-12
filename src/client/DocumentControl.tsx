/**
 * Read-aloud entry over one document.
 *
 * The preview header's action list is the only seat that knows both the file's
 * Host path and its Session, and it is mounted per open preview. Its occupant
 * renders nothing visible: it resolves the preview's content row from its own
 * node and portals the corner control there, above the document's first line.
 * @module dsh-ru-tts/client/DocumentControl
 */

import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconSpeakerOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { openPanelOf, previewContentOf, previewRootOf } from './document-placement.ts'
import { documentSpeech, documentTakeRunning } from './document-speech.ts'
import { selectionTextOf } from './document-text.ts'
import { isDocumentPath, sameDocumentPath } from './document-config.ts'
import type { RuTtsLocaleKey } from './locales.ts'

/**
 * Props the preview's header list passes.
 *
 * The slot is declared by DSH's document preview, which this package does not
 * build against, so the shape is stated here and checked by the browser suite.
 */
export interface DocumentActionsProps {
  /** Absolute path of the previewed file in its execution environment. */
  readonly absolutePath: string
  /** Session the preview belongs to. */
  readonly sessionId: string
  /** Localized copy. */
  readonly t: (key: RuTtsLocaleKey) => string
}

/**
 * Render the corner control over one document.
 * @param props - the previewed file, its Session and copy.
 * @returns the invisible sensor plus the portalled control, or the sensor alone.
 */
export function DocumentControl({ absolutePath, sessionId, t }: DocumentActionsProps): ReactNode {
  const state = useSyncExternalStore(
    documentSpeech.subscribe, documentSpeech.getState, documentSpeech.getState,
  )
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const [content, setContent] = useState<HTMLElement | null>(null)
  const selectionRef = useRef<string | null>(null)

  useLayoutEffect(() => {
    const root = previewRootOf(anchorRef.current)
    if (root === null) return undefined
    const sync = (): void => {
      setContent(current => {
        const next = previewContentOf(root)
        return current === next ? current : next
      })
    }
    sync()
    // The preview swaps its body and its state as the file loads and as the
    // renderer changes; both land on the root this sensor lives in.
    const observer = new MutationObserver(sync)
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-textpreview-state'],
      childList: true,
      subtree: true,
    })
    return () => { observer.disconnect() }
  }, [])

  const document = state.document
  // A stopped take keeps its card; the corner control offers the start again.
  const active = document !== null
    && document.sessionId === sessionId
    && sameDocumentPath(document.path, absolutePath)
    && documentTakeRunning(state)

  const rememberSelection = useCallback((): void => {
    selectionRef.current = content === null ? null : selectionTextOf(content, window.getSelection())
  }, [content])

  const activate = useCallback((): void => {
    if (documentSpeech.isActive(sessionId, absolutePath)) {
      documentSpeech.stop()
      return
    }
    // The player lives in the right Sidebar's panel; a preview drawn in a
    // floating pane has no panel to host it, and a take there would be audio
    // without a surface. The context menu asks the Sidebar for a pane first.
    if (openPanelOf(sessionId) === null) return
    const selection = selectionRef.current
    selectionRef.current = null
    void documentSpeech.start({
      sessionId,
      path: absolutePath,
      ...(selection === null ? {} : { selection }),
    })
  }, [absolutePath, sessionId])

  const sensor = (
    <span
      ref={anchorRef}
      className="ru-tts-docSensor"
      data-ru-tts-document={absolutePath}
      aria-hidden="true"
    />
  )
  // Only a readable document gets a control; every other preview keeps the bare
  // sensor. The sensor stays mounted in both cases: the player card finds its
  // preview through it, so making it conditional would detach a live take.
  if (!isDocumentPath(absolutePath) || content === null) return sensor
  const label = t(active ? 'docStop' : 'docRead')
  return (
    <>
      {sensor}
      {createPortal(
        <button
          type="button"
          className="ru-tts-docControl"
          data-ru-tts-doc-control=""
          data-active={String(active)}
          aria-label={label}
          aria-pressed={active}
          title={label}
          onPointerDown={rememberSelection}
          onClick={activate}
        >
          {active ? <IconStopFillRegular size={14} /> : <IconSpeakerOutlineRegular size={14} />}
        </button>,
        content,
      )}
    </>
  )
}
