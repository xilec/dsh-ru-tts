/**
 * The session speech dock: one full-width row above the composer.
 *
 * It is the only player surface. It stays mounted while the transcript scrolls
 * or a message row is virtualized, identifies the answer being played and moves
 * through the session's answer queue without closing on outside clicks.
 * @module dsh-ru-tts/client/SpeechDock
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconCloseOutlineRegular,
  IconRightUpOutlineRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { selectedModelOf, speechQueue } from './chat-text.ts'
import { errorKeyForCode } from './SpeakAction.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import type { PlayerBarLabels } from './PlayerBar.tsx'
import { usePlayerPrefs } from './player-prefs.ts'
import { speechSession } from './speech-session.ts'
import type { SpeechDockProps } from './slots.ts'

/** Render the dock while a session has a take. */
export function SpeechDock({ sessionId, useChat, useProjection, t }: SpeechDockProps) {
  const session = useSyncExternalStore(
    speechSession.subscribe, speechSession.getState, speechSession.getState,
  )
  const chat = useChat(snapshot => snapshot)
  const selectedModel = useProjection('modelSelection', selectedModelOf)
  const { rate, volume, setRate, setVolume } = usePlayerPrefs()
  const [jumpHint, setJumpHint] = useState<string | null>(null)

  useEffect(() => { speechSession.syncSession(sessionId) }, [sessionId])
  useEffect(() => { speechSession.setEntries(speechQueue(chat, selectedModel)) }, [chat, selectedModel])
  useEffect(() => { speechSession.setRate(rate) }, [rate])
  useEffect(() => { speechSession.setVolume(volume) }, [volume])
  useEffect(() => {
    const close = (): void => { speechSession.closeAll() }
    window.addEventListener('pagehide', close)
    return () => { window.removeEventListener('pagehide', close) }
  }, [])

  if (session.activeId === null || session.player === null) return null
  const index = session.entries.findIndex(entry => entry.messageId === session.activeId)
  const entry = session.entries[index]
  if (entry === undefined) return null
  const labels: PlayerBarLabels = {
    play: t('play'), pause: t('pause'), progress: t('progress'), rate: t('rate'),
    volume: t('volume'), mute: t('mute'), unmute: t('unmute'),
  }

  const jump = (): void => {
    const nodes = document.querySelectorAll<HTMLElement>('[data-ru-tts-message]')
    const target = [...nodes].find(node => node.dataset.ruTtsMessage === entry.messageId)
    if (target === undefined) {
      setJumpHint(t('jumpMissing'))
      return
    }
    setJumpHint(null)
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.classList.add('ru-tts-jumpTarget')
    window.setTimeout(() => { target.classList.remove('ru-tts-jumpTarget') }, 1200)
  }

  return (
    <div
      className="ru-tts-dock"
      data-ru-tts-dock=""
      data-ru-tts-status={session.player.status}
      data-ru-tts-current={session.player.currentTime.toFixed(3)}
      data-ru-tts-duration={session.player.duration.toFixed(3)}
      data-ru-tts-buffered={session.player.buffered.toFixed(3)}
      data-ru-tts-index={String(index + 1)}
      data-ru-tts-count={String(session.entries.length)}
      data-ru-tts-rate={rate.toFixed(1)}
      data-ru-tts-muted={String(session.muted)}
    >
      <div className="ru-tts-dockIdentity">
        <span className="ru-tts-dockOrdinal">
          {t('answer')} {index + 1} {t('of')} {session.entries.length}
        </span>
        <span className="ru-tts-dockExcerpt" title={entry.text}>{entry.excerpt}</span>
        <div className="ru-tts-dockActions">
          {/* The slot is always present: the spinner must never resize the row. */}
          <span className="ru-tts-dockBuffering" role="status" aria-live="polite">
            {session.player.buffering
              ? (
                <Tooltip label={t('bufferingHint')} side="top" delayMs={200} portal>
                  <span className="ru-tts-bufferingSpinner" aria-hidden="true" />
                </Tooltip>
              )
              : null}
            <span className="ru-tts-visuallyHidden">
              {session.player.buffering ? t('bufferingHint') : ''}
            </span>
          </span>
          <Tooltip label={t('previous')} side="top" delayMs={200} portal>
            <button
              type="button" className="ru-tts-dockAction" aria-label={t('previous')}
              disabled={index <= 0} onClick={() => { speechSession.previous() }}
            >
              <IconChevronLeftOutlineRegular size={14} />
            </button>
          </Tooltip>
          <Tooltip label={t('next')} side="top" delayMs={200} portal>
            <button
              type="button" className="ru-tts-dockAction" aria-label={t('next')}
              disabled={index >= session.entries.length - 1}
              onClick={() => { speechSession.next() }}
            >
              <IconChevronRightOutlineRegular size={14} />
            </button>
          </Tooltip>
          <Tooltip label={t('jump')} side="top" delayMs={200} portal>
            <button type="button" className="ru-tts-dockAction" aria-label={t('jump')} onClick={jump}>
              <IconRightUpOutlineRegular size={14} />
            </button>
          </Tooltip>
          <button
            type="button" className="ru-tts-dockClose" aria-label={t('close')}
            title={t('close')} onClick={() => { speechSession.closeAll() }}
          >
            <IconCloseOutlineRegular size={14} />
          </button>
        </div>
      </div>
      <PlayerBar
        state={{
          playing: session.player.playing,
          currentTime: session.player.currentTime,
          duration: session.player.duration,
        }}
        buffered={session.player.buffered}
        rate={rate}
        volume={volume}
        muted={session.muted}
        onToggle={() => { speechSession.toggle() }}
        onSeek={seconds => { speechSession.seek(seconds) }}
        onRateChange={setRate}
        onVolumeChange={setVolume}
        onMuteToggle={() => { speechSession.toggleMuted() }}
        labels={labels}
      />
      {session.failure === null ? null : (
        <div className="ru-tts-dockError" role="alert" title={session.failure.message}>
          {t(errorKeyForCode(session.failure.code))}
        </div>
      )}
      {jumpHint === null ? null : <div className="ru-tts-dockHint">{jumpHint}</div>}
    </div>
  )
}
