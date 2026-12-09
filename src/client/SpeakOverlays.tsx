/**
 * Speak buttons overlaid on every visible assistant answer.
 *
 * Chat exposes no slot at the start of an Assistant message: the action strip
 * sits under the closing answer only, and the turn-process header belongs to
 * the folded process rather than to the text. This manager therefore anchors a
 * flat button to each rendered Assistant row, reads the message from the Chat
 * snapshot and portals the control into the row without changing its layout.
 *
 * Visibility is CSS-driven (pointer over the hit area, keyboard focus); the
 * manager only owns the short reveal after an answer stops streaming while the
 * user can see it. The session dock remains the only player surface.
 * @module dsh-ru-tts/client/SpeakOverlays
 */

import type { ReactNode } from 'react'
import {
  memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import {
  IconLoadingOutlineRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { replyRows, selectedModelOf } from './chat-text.ts'
import type { ReplyRow, ReplyStatus } from './overlay-state.ts'
import { OVERLAY_FLASH_MS, finishedVisibly, replyStatuses } from './overlay-state.ts'
import { speechSession } from './speech-session.ts'
import { SpeakerIcon } from './SpeakerIcon.tsx'
import type { SpeakOverlayProps } from './slots.ts'

/** Assistant rows the overlay can anchor to. */
const ROW_SELECTOR = '[data-chat-flow-kind="assistant-step"]'
/** Marks the row that hosts an overlay; scoped so the host layout is intact. */
const ROW_CLASS = 'ru-tts-answerRow'
/** The absolutely positioned host the button is portaled into. */
const OVERLAY_CLASS = 'ru-tts-answerOverlay'
/** Row wrapper carrying the group part of its rendering. */
/** The transcript viewport, when the host renders one. */
const SCROLLER_SELECTOR = '[data-conversation-scroll]'

/** One answer whose overlay is mounted, with the durable id narrowed in. */
interface SpeakableAnswer {
  readonly nodeKey: string
  readonly messageId: string
  readonly text: string
  readonly model?: string
}

/** DOM host and snapshot entry of one mounted overlay. */
interface MountedAnswer {
  readonly row: HTMLElement
  readonly overlay: HTMLDivElement
  readonly entry: SpeakableAnswer
}

/** Props of the button rendered inside one overlay host. */
interface AnswerSpeakProps {
  readonly entry: SpeakableAnswer
  readonly flashing: boolean
  readonly ensureStatus: () => void
  readonly t: SpeakOverlayProps['t']
}

/** @param row - reply row of the current snapshot. @returns the answer such a row can speak. */
function speakableAnswer(row: ReplyRow): SpeakableAnswer | undefined {
  if (row.status === 'running' || row.messageId === undefined) return undefined
  return {
    nodeKey: row.nodeKey,
    messageId: row.messageId,
    text: row.text,
    ...(row.model === undefined ? {} : { model: row.model }),
  }
}

/** @returns whether two mounts describe the same answer content. */
function sameAnswer(left: SpeakableAnswer, right: SpeakableAnswer): boolean {
  return left.messageId === right.messageId
    && left.text === right.text
    && left.model === right.model
}

/**
 * Whether the answer is rendered inside the transcript viewport right now.
 * @param row - the Assistant row element.
 * @returns true when the row has layout and intersects the scrollport.
 */
function answerIsVisible(row: HTMLElement): boolean {
  if (!row.isConnected || row.getClientRects().length === 0) return false
  const bounds = row.getBoundingClientRect()
  const scroller = row.closest(SCROLLER_SELECTOR)
  if (scroller === null) return bounds.bottom > 0 && bounds.top < window.innerHeight
  const viewport = scroller.getBoundingClientRect()
  return bounds.bottom > viewport.top && bounds.top < viewport.bottom
}

/**
 * Whether a mutation can affect overlay mounts.
 *
 * Only Assistant-row additions and removals count, plus any `hidden` toggle:
 * folding and expanding a process flips the attribute on a container, which
 * reveals or hides the rows inside without touching them individually.
 * @param record - one mutation record.
 * @returns true when the manager should rescan the Chat DOM.
 */
function relevantMutation(record: MutationRecord): boolean {
  if (record.type === 'attributes') return record.target instanceof Element
  const nodes = [...record.addedNodes, ...record.removedNodes]
  for (const node of nodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const element = node as Element
    if (element.matches(ROW_SELECTOR) || element.querySelector(ROW_SELECTOR) !== null) return true
  }
  return false
}

/** Remove one overlay host and the row class it relied on. */
function detach(mount: MountedAnswer): void {
  mount.overlay.remove()
  mount.row.classList.remove(ROW_CLASS)
}

/** The flat speak button inside one overlay host. */
function AnswerSpeakView({ entry, flashing, ensureStatus, t }: AnswerSpeakProps): ReactNode {
  const session = useSyncExternalStore(
    speechSession.subscribe, speechSession.getState, speechSession.getState,
  )
  const active = session.activeId === entry.messageId
  const state = active ? session.player : null
  const loading = active && state?.status === 'loading'
  const playing = active && state?.playing === true

  const onClick = (): void => {
    if (loading) return
    ensureStatus()
    if (active && state !== null) {
      speechSession.toggle()
      return
    }
    speechSession.play(entry.messageId, entry.text, entry.model === undefined ? {} : { model: entry.model })
  }

  return (
    <span className="ru-tts-answerOverlayInner" data-flash={flashing ? 'true' : undefined}>
      <Tooltip label={t('speak')} side="bottom">
        <button
          type="button"
          className="ru-tts-button"
          aria-label={t('speak')}
          aria-pressed={playing}
          disabled={loading}
          onClick={onClick}
          onMouseEnter={ensureStatus}
          onFocus={ensureStatus}
        >
          {loading ? <IconLoadingOutlineRegular size={15} /> : <SpeakerIcon size={15} />}
        </button>
      </Tooltip>
    </span>
  )
}

const AnswerSpeak = memo(AnswerSpeakView)

/**
 * Attach one speak button to each visible Assistant answer of the session.
 *
 * Rendered in the composer dock seat so it lives for the whole Session and can
 * follow row mounting, folding and scrolling without owning any audio.
 */
export function SpeakOverlays({
  sessionId, useChat, useProjection, ensureStatus, t,
}: SpeakOverlayProps) {
  const chat = useChat(snapshot => snapshot)
  const selectedModel = useProjection('modelSelection', selectedModelOf)
  const rows = useMemo(() => replyRows(chat, selectedModel), [chat, selectedModel])

  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const sessionRef = useRef(sessionId)
  const statusesRef = useRef<Map<string, ReplyStatus>>(new Map())
  const mountedRef = useRef<Map<string, MountedAnswer>>(new Map())
  const timersRef = useRef<Map<string, number>>(new Map())
  const [flashing, setFlashing] = useState<ReadonlySet<string>>(() => new Set())
  const [, setVersion] = useState(0)

  /** Changes when a visible answer appears, settles or changes its content. */
  const settledSignature = useMemo(() => {
    let signature = ''
    for (const row of rows.values()) {
      if (row.status === 'running' || row.messageId === undefined) continue
      signature += `${row.nodeKey}:${row.messageId}:${row.text.length}:${row.model ?? ''};`
    }
    return signature
  }, [rows])

  /** Changes on every status transition, which is all the flash needs. */
  const statusSignature = useMemo(() => {
    let signature = ''
    for (const row of rows.values()) signature += `${row.nodeKey}:${row.status};`
    return signature
  }, [rows])

  const isVisible = useCallback((nodeKey: string): boolean => {
    const mount = mountedRef.current.get(nodeKey)
    return mount !== undefined && answerIsVisible(mount.row)
  }, [])

  /** Reconcile the overlay hosts with the Assistant rows currently in the DOM. */
  const sync = useCallback((): void => {
    const entries = rowsRef.current
    const previous = mountedRef.current
    const next = new Map<string, MountedAnswer>()
    let changed = false

    for (const row of document.querySelectorAll<HTMLElement>(ROW_SELECTOR)) {
      const nodeKey = row.dataset.chatNodeKey
      if (nodeKey === undefined) continue
      if (row.dataset.chatGroupPart === 'reasoning') continue
      if (row.hidden || !row.isConnected) continue
      const entry = entries.get(nodeKey)
      if (entry === undefined) continue
      const answer = speakableAnswer(entry)
      if (answer === undefined) continue

      const existing = previous.get(nodeKey)
      if (existing !== undefined && existing.row === row) {
        if (sameAnswer(existing.entry, answer)) {
          next.set(nodeKey, existing)
          continue
        }
        next.set(nodeKey, { row, overlay: existing.overlay, entry: answer })
        changed = true
        continue
      }
      if (existing !== undefined) detach(existing)
      if (row.getClientRects().length === 0) continue

      const overlay = document.createElement('div')
      overlay.className = OVERLAY_CLASS
      overlay.dataset.ruTtsMessage = answer.messageId
      row.classList.add(ROW_CLASS)
      row.prepend(overlay)
      next.set(nodeKey, { row, overlay, entry: answer })
      changed = true
    }

    for (const [nodeKey, mount] of previous) {
      if (next.has(nodeKey)) continue
      detach(mount)
      changed = true
    }

    mountedRef.current = next
    if (changed) setVersion(version => version + 1)
  }, [])

  /** Reveal the given answers for the flash window and schedule the fade. */
  const reveal = useCallback((nodeKeys: readonly string[]): void => {
    if (nodeKeys.length === 0) return
    setFlashing(previous => {
      const next = new Set(previous)
      for (const nodeKey of nodeKeys) next.add(nodeKey)
      return next
    })
    for (const nodeKey of nodeKeys) {
      const existing = timersRef.current.get(nodeKey)
      if (existing !== undefined) window.clearTimeout(existing)
      const timer = window.setTimeout(() => {
        timersRef.current.delete(nodeKey)
        setFlashing(previous => {
          if (!previous.has(nodeKey)) return previous
          const next = new Set(previous)
          next.delete(nodeKey)
          return next
        })
      }, OVERLAY_FLASH_MS)
      timersRef.current.set(nodeKey, timer)
    }
  }, [])

  // Session switch: drop every host, timer and remembered status so the new
  // session's history starts quiet and its running answers can still flash.
  useLayoutEffect(() => {
    if (sessionRef.current === sessionId) return
    sessionRef.current = sessionId
    for (const timer of timersRef.current.values()) window.clearTimeout(timer)
    timersRef.current.clear()
    for (const mount of mountedRef.current.values()) detach(mount)
    mountedRef.current = new Map()
    statusesRef.current = replyStatuses(rowsRef.current)
    setFlashing(new Set())
    setVersion(version => version + 1)
  }, [sessionId])

  useLayoutEffect(() => { sync() }, [settledSignature, selectedModel, sync])

  useLayoutEffect(() => {
    const current = rowsRef.current
    const finished = finishedVisibly(statusesRef.current, current, isVisible)
    statusesRef.current = replyStatuses(current)
    reveal(finished)
  }, [statusSignature, isVisible, reveal])

  useEffect(() => {
    let frame: number | null = null
    const schedule = (): void => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        sync()
      })
    }
    const observer = new MutationObserver(records => {
      if (!records.some(relevantMutation)) return
      schedule()
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden'],
    })
    schedule()
    return () => {
      observer.disconnect()
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
  }, [sync])

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer)
    timersRef.current.clear()
    for (const mount of mountedRef.current.values()) detach(mount)
    mountedRef.current = new Map()
  }, [])

  const portals: ReactNode[] = []
  for (const [nodeKey, mount] of mountedRef.current) {
    portals.push(createPortal(
      <AnswerSpeak
        entry={mount.entry}
        flashing={flashing.has(nodeKey)}
        ensureStatus={ensureStatus}
        t={t}
      />,
      mount.overlay,
      nodeKey,
    ))
  }
  return <>{portals}</>
}
