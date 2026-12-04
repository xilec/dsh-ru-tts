/**
 * Transport row shared by the session dock: play/pause, a seekable progress
 * track with a buffered-ahead band, a played / buffered readout, pitch-safe
 * rate, volume and mute. The track spans the received audio while a take is
 * still growing and the final duration once it ends.
 * @module dsh-ru-tts/client/PlayerBar
 */

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, WheelEvent as ReactWheelEvent } from 'react'
import {
  IconPauseOutlineRegular, IconPlayOutlineRegular, IconSpeakerOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { RATE_STEP, clampRate } from './player-prefs.ts'


/** Copy shown next to the controls. */
export interface PlayerBarLabels {
  play: string
  pause: string
  progress: string
  rate: string
  volume: string
  mute: string
  unmute: string
  buffered: string
}

/** What the bar renders. */
export interface PlayerBarState {
  playing: boolean
  currentTime: number
  duration: number
}

/** Props of the transport row. */
export interface PlayerBarProps {
  state: PlayerBarState
  buffered?: number | undefined
  buffering?: boolean | undefined
  rate: number
  volume: number
  muted: boolean
  onToggle(): void
  onSeek(seconds: number): void
  onRateChange(rate: number): void
  onVolumeChange(volume: number): void
  onMuteToggle(): void
  labels: PlayerBarLabels
}

/** @returns seconds as `m:ss` for the readout. */
function time(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/** Render the dock's transport controls. */
export function PlayerBar({
  state, buffered, buffering, rate, volume, muted,
  onToggle, onSeek, onRateChange, onVolumeChange, onMuteToggle, labels,
}: PlayerBarProps) {
  const [rateDraft, setRateDraft] = useState(rate.toFixed(1))
  const rateRef = useRef<HTMLInputElement | null>(null)
  const typing = useRef(false)
  useEffect(() => { if (!typing.current) setRateDraft(rate.toFixed(1)) }, [rate])

  const duration = Math.max(0, state.duration)
  const played = Math.min(duration, Math.max(0, state.currentTime))
  const received = Math.min(duration, Math.max(played, buffered ?? duration))
  const receivedRatio = duration > 0 ? received / duration : 0
  const playedRatio = duration > 0 ? played / duration : 0

  const onWheel = (event: ReactWheelEvent<HTMLInputElement>): void => {
    event.preventDefault()
    const step = event.deltaY < 0 ? RATE_STEP : -RATE_STEP
    onRateChange(clampRate((Number(rateRef.current?.value ?? rate) || rate) + step))
  }


  const commitRate = (): void => {
    typing.current = false
    const parsed = Number(rateDraft)
    onRateChange(rateDraft.trim() !== '' && Number.isFinite(parsed) ? parsed : rate)
  }

  return (
    <div className="ru-tts-playerBar">
      <button
        type="button"
        className="ru-tts-barAction"
        aria-label={state.playing ? labels.pause : labels.play}
        onClick={onToggle}
      >
        {state.playing
          ? <IconPauseOutlineRegular size={14} />
          : <IconPlayOutlineRegular size={14} />}
      </button>
      <div className="ru-tts-trackWrap">
        <input
          type="range"
          className="ru-tts-track"
          min={0}
          max={duration || 1}
          step={0.01}
          value={played}
          aria-label={labels.progress}
          data-ru-tts-played={played.toFixed(3)}
          data-ru-tts-buffered={received.toFixed(3)}
          onChange={(event) => { onSeek(Number(event.currentTarget.value)) }}
          style={{
            '--ru-tts-played': `${(playedRatio * 100).toFixed(2)}%`,
            '--ru-tts-received': `${(receivedRatio * 100).toFixed(2)}%`,
          } as CSSProperties}

        />
        <span className="ru-tts-time">
          {time(played)} / {time(received)}
          {buffering === true ? ` · ${labels.buffered}` : ''}
        </span>
      </div>
      <label className="ru-tts-option" title={labels.rate}>
        <input
          ref={rateRef}
          className="ru-tts-rate"
          aria-label={labels.rate}
          value={rateDraft}
          onFocus={() => { typing.current = true }}
          onBlur={commitRate}
          onChange={(event) => { setRateDraft(event.currentTarget.value) }}
          onKeyDown={(event) => { if (event.key === 'Enter') commitRate() }}
          onWheel={onWheel}
        />
        <span aria-hidden="true">×</span>
      </label>
      <button
        type="button"
        className={muted ? 'ru-tts-barAction ru-tts-muted' : 'ru-tts-barAction'}
        aria-label={muted ? labels.unmute : labels.mute}
        aria-pressed={muted}
        onClick={onMuteToggle}
      >
        <IconSpeakerOutlineRegular size={14} />
      </button>
      <input
        type="range"
        className="ru-tts-volume"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        aria-label={labels.volume}
        onChange={(event) => { onVolumeChange(Number(event.currentTarget.value)) }}
      />
    </div>
  )
}
