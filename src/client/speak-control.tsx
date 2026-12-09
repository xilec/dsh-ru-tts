/**
 * The speak control shared by the action strip and the answer overlay.
 *
 * One hook owns the store subscription, the active/loading state and the click
 * contract; one component renders the tooltip and the button so the two entries
 * cannot drift apart.
 * @module dsh-ru-tts/client/speak-control
 */

import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { IconLoadingOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SpeechPlayerState } from './speech-player.ts'
import { speechSession } from './speech-session.ts'
import { SpeakerIcon } from './SpeakerIcon.tsx'

/** One message a speak control can start or toggle. */
export interface SpeakTarget {
  readonly messageId: string
  readonly text?: string
  readonly model?: string
}

/** Live state and activation of one message's speak control. */
export interface SpeakControlState {
  readonly loading: boolean
  readonly playing: boolean
  /** The active take of this message, or null while another message plays. */
  readonly player: SpeechPlayerState | null
  /** Warm the engine status mirror; also runs on hover and focus. */
  readonly warm: () => void
  readonly activate: () => void
}

/**
 * Subscribe one control to the session store.
 * @param target - message identity and its speakable text.
 * @param ensureStatus - warms the engine status mirror.
 * @returns the state the button renders and its activation handler.
 */
export function useSpeakControl(
  target: SpeakTarget,
  ensureStatus: () => void,
): SpeakControlState {
  const session = useSyncExternalStore(
    speechSession.subscribe, speechSession.getState, speechSession.getState,
  )
  const active = session.activeId === target.messageId
  const player = active ? session.player : null
  const loading = active && player?.status === 'loading'
  const playing = active && player?.playing === true

  const activate = (): void => {
    if (loading) return
    ensureStatus()
    if (active && player !== null) {
      speechSession.toggle()
      return
    }
    if (target.text === undefined || target.text.trim() === '') {
      speechSession.play(target.messageId)
      return
    }
    speechSession.play(
      target.messageId,
      target.text,
      target.model === undefined ? {} : { model: target.model },
    )
  }

  return { loading, playing, player, warm: ensureStatus, activate }
}

/** Props of the rendered control. */
export interface SpeakButtonProps {
  readonly control: SpeakControlState
  /** Tooltip and fallback accessible name. */
  readonly label: string
  /** Accessible name when several buttons share one label. */
  readonly ariaLabel?: string
}

/** The flat speaker button with its tooltip and loading state. */
export function SpeakButton({ control, label, ariaLabel }: SpeakButtonProps): ReactNode {
  return (
    <Tooltip label={label} side="bottom">
      <button
        type="button"
        className="ru-tts-button"
        aria-label={ariaLabel ?? label}
        aria-pressed={control.playing}
        disabled={control.loading}
        onClick={control.activate}
        onMouseEnter={control.warm}
        onFocus={control.warm}
      >
        {control.loading ? <IconLoadingOutlineRegular size={15} /> : <SpeakerIcon size={15} />}
      </button>
    </Tooltip>
  )
}
