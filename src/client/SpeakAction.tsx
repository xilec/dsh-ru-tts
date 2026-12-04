/**
 * The one action contributed to each finalized assistant message: synthesize
 * the message through the Host route and play the returned WAV. There is no
 * dock and no visible player — only the action button and its state.
 * @module dsh-ru-tts/client/SpeakAction
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { IconLoadingOutlineRegular, IconWarningTriangleOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { speakableTextFor } from './chat-text.ts'
import { TtsClientError } from './api.ts'
import type { RuTtsLocaleKey } from './locales.ts'
import { SpeakerIcon } from './SpeakerIcon.tsx'
import type { SpeakActionProps } from './slots.ts'

/** Lifecycle of one action. */
type Phase = 'idle' | 'loading' | 'playing' | 'error'

/** Map a stable failure code onto localized copy. */
export function errorKeyFor(failure: TtsClientError | 'empty'): RuTtsLocaleKey {
  if (failure === 'empty') return 'emptyText'
  switch (failure.code) {
    case 'not-configured':
    case 'bundle-missing':
      return 'error.notReady'
    case 'service-not-found':
      return 'error.service'
    case 'bad-request':
    case 'text-invalid':
    case 'voice-unknown':
      return 'error.badRequest'
    case 'timeout':
      return 'error.timeout'
    case 'engine-failed':
      return 'error.engine'
    default:
      return 'error.generic'
  }
}

/** Render one assistant message's speak action. */
export function SpeakAction({ messageId, useChat, ensureStatus, synthesize, t }: SpeakActionProps) {
  const text = useChat(snapshot => speakableTextFor(snapshot, messageId))
  const [phase, setPhase] = useState<Phase>('idle')
  const [failure, setFailure] = useState<TtsClientError | 'empty' | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const url = useRef<string | null>(null)

  useEffect(() => () => {
    audio.current?.pause()
    if (url.current !== null) URL.revokeObjectURL(url.current)
  }, [])

  const onClick = useCallback(() => {
    if (phase === 'loading') return
    if (audio.current !== null) {
      if (audio.current.paused) {
        void audio.current.play().then(() => setPhase('playing'), () => setPhase('idle'))
      } else {
        audio.current.pause()
        setPhase('idle')
      }
      return
    }
    if (text === undefined || text.trim() === '') {
      setFailure('empty')
      return
    }
    setPhase('loading')
    setFailure(null)
    void synthesize({ text }).then((blob) => {
      const next = URL.createObjectURL(blob)
      url.current = next
      const element = new Audio(next)
      audio.current = element
      element.onended = () => setPhase('idle')
      // A first synthesis loads a cold model, so the cached status is stale.
      ensureStatus()
      return element.play()
    }).then(() => {
      setPhase('playing')
    }).catch((error: unknown) => {
      setPhase('error')
      setFailure(error instanceof TtsClientError ? error : new TtsClientError('generic', String(error)))
    })
  }, [ensureStatus, phase, synthesize, text])

  const label = phase === 'loading' ? t('synthesizing') : phase === 'playing' ? t('stop') : t('speak')
  const message = failure === null ? null : t(errorKeyFor(failure))

  return (
    <span className="ru-tts-root">
      <Tooltip label={label} side="bottom">
        <button
          type="button"
          className="ru-tts-button"
          aria-label={label}
          aria-pressed={phase === 'playing'}
          data-action-ongoing={phase === 'loading' ? '' : undefined}
          onClick={onClick}
          onMouseEnter={ensureStatus}
          onFocus={ensureStatus}
        >
          {phase === 'loading'
            ? <IconLoadingOutlineRegular size={15} />
            : <SpeakerIcon size={15} />}
        </button>
      </Tooltip>
      {message === null
        ? null
        : (
          <Tooltip label={message} side="bottom">
            <span className="ru-tts-failure" role="img" aria-label={message}>
              <IconWarningTriangleOutlineRegular size={14} />
            </span>
          </Tooltip>
        )}
    </span>
  )
}
