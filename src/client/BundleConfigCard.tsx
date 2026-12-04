/**
 * The plugin's configuration card in `plugins.bundle.config`: engine paths,
 * budgets, the bundle release URL, audition, Save/Discard, a status banner and
 * the model-bundle download control. The platform's SettingsForm provides the
 * frame and the save semantics.
 * @module dsh-ru-tts/client/BundleConfigCard
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { SettingsForm, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives'
import { AUDITION_TEXT } from '../settings.ts'
import type { BundleSnapshot } from '../settings.ts'
import { cancelBundleDownload, fetchBundleStatus, startBundleDownload, TtsClientError } from './api.ts'
import { errorKeyFor } from './SpeakAction.tsx'
import { ensureTtsStatus } from './status.ts'
import type { RuTtsLocaleKey } from './locales.ts'
import type { BundleConfigCardProps } from './slots.ts'

/** Coerce an unknown rejection into the client's error type. */
function toError(error: unknown): TtsClientError {
  return error instanceof TtsClientError ? error : new TtsClientError('generic', String(error))
}

/** Compact byte count for the progress line. */
function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

/** Render the card's form. */
export function BundleConfigCard({
  view, useForm, edit, resetField, save, discard, synthesize, t,
}: BundleConfigCardProps) {
  const state = useForm(snapshot => snapshot)
  const [bundle, setBundle] = useState<BundleSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [bundleFailure, setBundleFailure] = useState<TtsClientError | null>(null)
  const [auditioning, setAuditioning] = useState(false)
  const [failure, setFailure] = useState<TtsClientError | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const url = useRef<string | null>(null)

  useEffect(() => () => {
    audio.current?.pause()
    if (url.current !== null) URL.revokeObjectURL(url.current)
  }, [])

  useEffect(() => {
    let live = true
    const read = (): void => { void fetchBundleStatus().then(next => { if (live) setBundle(next) }, () => {}) }
    read()
    if (bundle?.state !== 'running') return () => { live = false }
    const timer = setInterval(read, 1000)
    return () => { live = false; clearInterval(timer) }
  }, [bundle?.state])

  const download = useCallback(() => {
    setBundleFailure(null)
    void startBundleDownload().then(setBundle).catch((error: unknown) => { setBundleFailure(toError(error)) })
  }, [])

  const cancel = useCallback(() => {
    void cancelBundleDownload()
      .then(() => fetchBundleStatus())
      .then(setBundle)
      .catch((error: unknown) => { setBundleFailure(toError(error)) })
  }, [])

  const audition = useCallback(() => {
    if (auditioning) return
    setAuditioning(true)
    setFailure(null)
    void synthesize({ text: AUDITION_TEXT }).then((blob) => {
      setAuditioning(false)
      ensureTtsStatus()
      if (url.current !== null) URL.revokeObjectURL(url.current)
      url.current = URL.createObjectURL(blob)
      audio.current = new Audio(url.current)
      return audio.current.play()
    }).catch((error: unknown) => {
      setAuditioning(false)
      setFailure(toError(error))
    })
  }, [auditioning, synthesize])

  if (view !== 'page') return null
  const disabled = !state.writable
  const failureKey: RuTtsLocaleKey | null = failure === null ? null : errorKeyFor(failure)
  const running = bundle?.state === 'running'
  const percent = running && (bundle.bytesTotal ?? 0) > 0
    ? Math.min(100, Math.round(((bundle.bytesDone ?? 0) / bundle.bytesTotal!) * 100))
    : 0

  const field = (id: string, label: string, hint: string, name: 'servicePath' | 'bundlePath' | 'onnxRuntimePath' | 'voice' | 'maxChars' | 'timeoutMs' | 'bundleUrl', numeric = false) => (
    <SettingsValueField
      id={`ru-tts-${id}`}
      label={label}
      hint={hint}
      overriddenLabel={t('overridden')}
      resetLabel={t('reset')}
      invalidLabel={t('invalidNumber')}
      disabled={disabled}
      numeric={numeric}
      {...state[name]}
      onEdit={(text: string) => { edit(name, text) }}
      onReset={() => { resetField(name) }}
    />
  )

  const choice = (
    id: string, label: string, hint: string,
    name: 'voice' | 'codeBlockMode' | 'englishReading' | 'tableMode',
    options: readonly string[],
  ) => (
    <label className="ru-tts-choice" htmlFor={`ru-tts-${id}`}>
      <span>{label}</span>
      <select
        id={`ru-tts-${id}`}
        value={state[name].text}

        disabled={disabled}
        onChange={(event) => { edit(name, event.currentTarget.value) }}
      >
        {(options.length === 0 ? [state[name].text] : options).map(option => (

          <option key={option} value={option}>{option === '' ? t('voiceDefault') : option}</option>
        ))}
      </select>
      <small>{hint}</small>
    </label>
  )

  return (
    <SettingsForm
      labels={{
        unavailable: t('unavailable'),
        readOnly: t('readOnly'),
        saveFailed: t('saveFailed'),
        save: t('save'),
        saving: t('saving'),
      }}
      state={state}
      onSave={save}
      onDiscard={discard}
    >
      <p className={state.ready ? 'ru-tts-banner' : 'ru-tts-banner ru-tts-banner-warn'} role="status">
        {state.ready ? t('statusReady') : `${t('statusNotReady')} ${state.detail ?? ''}`}
      </p>
      <details className="ru-tts-details">
        <summary>{t('engineSettings')}</summary>
        {field('service-path', t('servicePath'), t('servicePathHint'), 'servicePath')}
        {field('bundle-path', t('bundlePath'), t('bundlePathHint'), 'bundlePath')}
        {field('onnx-runtime', t('onnxRuntimePath'), t('onnxRuntimePathHint'), 'onnxRuntimePath')}
        {field('max-chars', t('maxChars'), t('maxCharsHint'), 'maxChars', true)}
        {field('timeout-ms', t('timeoutMs'), t('timeoutMsHint'), 'timeoutMs', true)}
        {field('bundle-url', t('bundleUrl'), t('bundleUrlHint'), 'bundleUrl')}
      </details>
      <section className="ru-tts-reading" aria-label={t('readingSection')}>
        <h3 className="ru-tts-bundleTitle">{t('readingSection')}</h3>
        {choice(
          'voice', t('voice'), t('voiceHint'), 'voice',
          state.voices.map(voice => voice.id),
        )}
        {choice('code-block', t('codeBlockMode'), t('codeBlockModeHint'), 'codeBlockMode', ['brief', 'full'])}
        {choice('english', t('englishReading'), t('englishReadingHint'), 'englishReading', ['auto', 'native', 'narrated'])}
        {choice('table', t('tableMode'), t('tableModeHint'), 'tableMode', ['full', 'announce', 'skip'])}
      </section>


      <section className="ru-tts-bundle" aria-label={t('bundleSection')}>
        <h3 className="ru-tts-bundleTitle">{t('bundleSection')}</h3>
        <p className="ru-tts-bundleMeta" role="status">
          {bundle?.installed.valid ? t('bundleInstalled') : t('bundleMissing')}
        </p>
        {running
          ? (
            <>
              <p className="ru-tts-bundleMeta">
                {t('bundlePhase')} {bundle.phase ?? 'download'}
                {bundle.fileName !== undefined ? ` · ${bundle.fileName}` : ''}
                {bundle.bytesTotal !== undefined && bundle.bytesTotal > 0
                  ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}`
                  : ''}
              </p>
              <progress className="ru-tts-progress" max={100} value={percent} aria-label={t('bundleProgress')} />
              <button type="button" className="ru-tts-buttonLabeled" disabled={busy} onClick={cancel}>
                {t('bundleCancel')}
              </button>
            </>
          )
          : (
            <button type="button" className="ru-tts-buttonLabeled" disabled={busy} onClick={download}>
              {t('bundleDownload')}
            </button>
          )}
        {bundle?.state === 'failed'
          ? <p className="ru-tts-fieldError" role="status">{t('bundleFailed')} {bundle.detail ?? bundle.code}</p>
          : null}
        {bundleFailure !== null
          ? <p className="ru-tts-fieldError" role="status">{t('bundleFailed')} {bundleFailure.message}</p>
          : null}
      </section>

      <section className="ru-tts-audition" aria-label={t('audition')}>
        <button type="button" className="ru-tts-buttonLabeled" disabled={auditioning} onClick={audition}>
          {auditioning ? t('auditioning') : t('audition')}
        </button>
        <p className="ru-tts-auditionHint">{t('auditionHint')}</p>
        {failureKey !== null ? <p className="ru-tts-fieldError" role="status">{t(failureKey)}</p> : null}
      </section>
    </SettingsForm>
  )
}
