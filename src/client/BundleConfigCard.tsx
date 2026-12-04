/**
 * The plugin's configuration card in `plugins.bundle.config`: engine paths,
 * the model voice map, reading playback, the pronunciation dictionary, the
 * bundle download control and an audition sample. The platform's SettingsForm
 * provides the frame and the save semantics.
 * @module dsh-ru-tts/client/BundleConfigCard
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { SettingsForm, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives'
import { AUDITION_TEXT } from '../settings.ts'
import type { BundleSnapshot } from '../settings.ts'
import {
  DEFAULT_MODEL_VOICE, MODEL_MAP_DEFAULT_KEY, addModelEntry, modelVoiceMapIsValid,
  parseModelVoiceMap, removeModelEntry, serializeModelVoiceMap,
} from '../model-voice-map.ts'
import type { ModelSpeechSettings, ModelVoiceMap } from '../model-voice-map.ts'
import { cancelBundleDownload, fetchBundleStatus, startBundleDownload, TtsClientError } from './api.ts'
import { DictionaryEditor } from './DictionaryEditor.tsx'
import { Expander } from './Expander.tsx'
import { errorKeyFor } from './SpeakAction.tsx'
import { ensureTtsStatus } from './status.ts'
import type { RuTtsLocaleKey } from './locales.ts'
import type { ModelOption } from './model-options.ts'
import { MAX_RATE, MIN_RATE, RATE_STEP, clampRate, clampVolume, usePlayerPrefs } from './player-prefs.ts'
import type { BundleConfigCardProps } from './slots.ts'

/** Narrow an unknown rejection to the client's error type. */
function toError(error: unknown): TtsClientError {
  return error instanceof TtsClientError ? error : new TtsClientError('generic', String(error))
}

/** Compact byte count for the progress line. */
function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

/** Display a byte budget in MiB while the settings field keeps bytes. */
function bytesToMibText(bytes: string): string {
  if (bytes.trim() === '') return ''
  const value = Number(bytes)
  return Number.isFinite(value) ? String(Math.round(value / (1024 * 1024))) : bytes
}

/** Convert an edited MiB value back to the byte string the Host stores. */
function mibToBytesText(mib: string): string {
  const value = Number(mib)
  return mib.trim() !== '' && Number.isFinite(value) && value > 0
    ? String(Math.round(value * 1024 * 1024))
    : mib
}

/** Render the card's form and its audition block. */
export function BundleConfigCard({
  view, useForm, edit, resetField, save, discard, synthesize, listModels, savedVoiceFor, clearCache, t,
}: BundleConfigCardProps) {
  const state = useForm(snapshot => snapshot)
  const [bundle, setBundle] = useState<BundleSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [bundleFailure, setBundleFailure] = useState<TtsClientError | null>(null)
  const [clearing, setClearing] = useState(false)
  const [cacheFailure, setCacheFailure] = useState<TtsClientError | null>(null)
  const [auditioning, setAuditioning] = useState(false)
  const [failure, setFailure] = useState<TtsClientError | null>(null)
  const [sampleText, setSampleText] = useState(AUDITION_TEXT)
  const [models, setModels] = useState<ModelOption[]>([])
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [modelQuery, setModelQuery] = useState('')
  const [modelPickerOpen, setModelPickerOpen] = useState(false)
  const [selectedModel, setSelectedModel] = useState<string>(MODEL_MAP_DEFAULT_KEY)
  const [newModel, setNewModel] = useState('')
  const { rate, volume, setRate, setVolume } = usePlayerPrefs()
  const [rateDraft, setRateDraft] = useState(() => rate.toFixed(1))
  const audio = useRef<HTMLAudioElement | null>(null)
  const url = useRef<string | null>(null)
  const listModelsRef = useRef(listModels)
  listModelsRef.current = listModels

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

  // The catalog is Host state: a failure only hides the picker's options, the
  // operator can still type a model id by hand.
  useEffect(() => {
    let live = true
    void listModelsRef.current().then((next) => {
      if (!live) return
      setModels(next.models)
      setModelsError(next.error)
    }, (error: unknown) => {
      if (!live) return
      setModelsError(error instanceof Error ? error.message : String(error))
    })
    return () => { live = false }
  }, [])

  useEffect(() => { setRateDraft(rate.toFixed(1)) }, [rate])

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

  const clear = useCallback(() => {
    if (clearing) return
    setClearing(true)
    setCacheFailure(null)
    void clearCache().catch((error: unknown) => { setCacheFailure(toError(error)) }).finally(() => { setClearing(false) })
  }, [clearing, clearCache])

  // The map is staged text, so parsing on every render keeps the editor honest.
  const mapText = state.modelVoiceMap.text
  const modelMap = parseModelVoiceMap(mapText, {
    voice: state.voice.text,
    codeBlockMode: state.codeBlockMode.text,
    englishReading: state.englishReading.text,
    tableMode: state.tableMode.text,
  })
  const mapValid = modelVoiceMapIsValid(mapText)
  const selectedKey = selectedModel === MODEL_MAP_DEFAULT_KEY || modelMap.models[selectedModel] !== undefined
    ? selectedModel
    : MODEL_MAP_DEFAULT_KEY
  const selectedEntry = selectedKey === MODEL_MAP_DEFAULT_KEY
    ? modelMap.default
    : modelMap.models[selectedKey] ?? modelMap.default

  const stageMap = (next: ModelVoiceMap): void => { edit('modelVoiceMap', serializeModelVoiceMap(next)) }
  const changeEntry = (patch: Partial<ModelSpeechSettings>): void => {
    if (selectedKey === MODEL_MAP_DEFAULT_KEY) {
      stageMap({ default: { ...modelMap.default, ...patch }, models: modelMap.models })
      return
    }
    stageMap({
      default: modelMap.default,
      models: {
        ...modelMap.models,
        [selectedKey]: { ...(modelMap.models[selectedKey] ?? modelMap.default), ...patch },
      },
    })
  }

  const newModelId = newModel.trim()
  const terms = modelQuery.trim().toLocaleLowerCase().split(/\s+/).filter(term => term !== '')
  const visibleModels = models
    .filter((model) => {
      const haystack = `${model.name} ${model.id} ${model.providerName} ${model.provider}`.toLocaleLowerCase()
      return terms.every(term => haystack.includes(term))
    })
    .slice(0, 40)
  const canAddModel = newModelId !== '' && newModelId !== MODEL_MAP_DEFAULT_KEY
    && modelMap.models[newModelId] === undefined
  const chooseModel = (model: ModelOption): void => {
    setNewModel(model.id)
    setModelQuery(model.name === model.id ? model.id : `${model.name} — ${model.id}`)
    setModelPickerOpen(false)
  }
  const addSelectedModel = (): void => {
    if (!canAddModel) return
    stageMap(addModelEntry(modelMap, newModelId))
    setNewModel('')
    setModelQuery('')
    setModelPickerOpen(false)
    setSelectedModel(newModelId)
  }
  const removeSelectedModel = (): void => {
    if (selectedKey === MODEL_MAP_DEFAULT_KEY) return
    stageMap(removeModelEntry(modelMap, selectedKey))
    setSelectedModel(MODEL_MAP_DEFAULT_KEY)
  }

  const commitRate = (text: string): void => {
    setRateDraft(text)
    const parsed = Number(text)
    if (text.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_RATE && parsed <= MAX_RATE) {
      setRate(clampRate(parsed))
    }
  }

  const auditionText = sampleText.trim() === '' ? AUDITION_TEXT : sampleText.trim()
  const audition = useCallback(() => {
    if (auditioning) return
    setAuditioning(true)
    setFailure(null)
    // Audition reads the accepted section, not the staged drafts: a map edit
    // cannot be heard before Save. The sample phrase stays a local draft.
    const savedVoice = savedVoiceFor(selectedKey)
    void synthesize({
      text: auditionText,
      ...(savedVoice === '' ? {} : { voice: savedVoice }),
    }).then((blob) => {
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
  }, [auditioning, auditionText, selectedKey, synthesize, savedVoiceFor])

  if (view !== 'page') return null
  const disabled = !state.writable
  const budgetText = bytesToMibText(state.cacheMaxBytes.text)
  const budgetField = {
    ...state.cacheMaxBytes,
    text: budgetText,
    invalid: state.cacheMaxBytes.invalid
      || (budgetText.trim() !== '' && !Number.isFinite(Number(budgetText))),
  }
  const failureKey: RuTtsLocaleKey | null = failure === null ? null : errorKeyFor(failure)

  const running = bundle?.state === 'running'
  const percent = running && (bundle.bytesTotal ?? 0) > 0
    ? Math.min(100, Math.round(((bundle.bytesDone ?? 0) / bundle.bytesTotal!) * 100))
    : 0
  const voices = state.voices.length > 0
    ? state.voices.map(voice => voice.id)
    : []
  if (selectedEntry.voice !== '' && !voices.includes(selectedEntry.voice)) voices.push(selectedEntry.voice)

  const field = (
    id: string, label: string, hint: string,
    name: 'servicePath' | 'bundlePath' | 'onnxRuntimePath' | 'maxChars' | 'timeoutMs' | 'bundleUrl' | 'cacheMaxAgeDays',
    numeric = false,
  ) => (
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
    options: readonly string[], value: string, onEdit: (value: string) => void,
    defaultLabel?: string,
  ) => (
    <label className="ru-tts-choice" htmlFor={`ru-tts-${id}`}>
      <span>{label}</span>
      <select
        id={`ru-tts-${id}`}
        value={value}
        disabled={disabled}
        onChange={(event) => { onEdit(event.currentTarget.value) }}
      >
        {defaultLabel === undefined ? null : <option value="">{defaultLabel}</option>}
        {options.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
      <small>{hint}</small>
    </label>
  )

  const defaultVoice = modelMap.default.voice === '' ? DEFAULT_MODEL_VOICE : modelMap.default.voice
  const inheritVoice = `${t('voiceDefault')} (${defaultVoice})`

  return (
    <>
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
        <Expander title={t('engineSettings')} hint={t('engineHint')}>
          {field('service-path', t('servicePath'), t('servicePathHint'), 'servicePath')}
          {field('bundle-path', t('bundlePath'), t('bundlePathHint'), 'bundlePath')}
          {field('onnx-runtime', t('onnxRuntimePath'), t('onnxRuntimePathHint'), 'onnxRuntimePath')}
          {field('max-chars', t('maxChars'), t('maxCharsHint'), 'maxChars', true)}
          {field('timeout-ms', t('timeoutMs'), t('timeoutMsHint'), 'timeoutMs', true)}
          {field('bundle-url', t('bundleUrl'), t('bundleUrlHint'), 'bundleUrl')}
        </Expander>
        <Expander title={t('modelSection')} hint={t('modelHint')}>
          {mapValid ? null : <p className="ru-tts-fieldError" role="status">{t('modelInvalid')}</p>}
          <div className="ru-tts-modelRow">
            <label className="ru-tts-choice" htmlFor="ru-tts-model-entry">
              <span>{t('modelEntryLabel')}</span>
              <select
                id="ru-tts-model-entry"
                className="ru-tts-select"
                value={selectedKey}
                disabled={disabled}
                onChange={(event) => { setSelectedModel(event.currentTarget.value) }}
              >
                <option value={MODEL_MAP_DEFAULT_KEY}>{t('modelDefaultLabel')}</option>
                {Object.keys(modelMap.models).map(id => <option key={id} value={id}>{id}</option>)}
              </select>
            </label>
            <div className="ru-tts-readingField">
              <span className="ru-tts-readingLabel">{t('modelAddLabel')}</span>
              <div className="ru-tts-modelAddRow">
                <div
                  className="ru-tts-modelPicker"
                  onBlur={(event) => {
                    const next = event.relatedTarget
                    if (next instanceof Node && event.currentTarget.contains(next)) return
                    setModelPickerOpen(false)
                  }}
                >
                  <input
                    id="ru-tts-model-new"
                    className="ru-tts-modelInput"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={modelPickerOpen}
                    aria-controls="ru-tts-model-options"
                    value={modelQuery}
                    placeholder={t('modelAddPlaceholder')}
                    disabled={disabled}
                    onFocus={() => { setModelPickerOpen(true) }}
                    onChange={(event) => {
                      setModelQuery(event.currentTarget.value)
                      setNewModel(event.currentTarget.value)
                      setModelPickerOpen(true)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') { setModelPickerOpen(false); return }
                      if (event.key === 'ArrowDown') { event.preventDefault(); setModelPickerOpen(true); return }
                      if (event.key !== 'Enter') return
                      event.preventDefault()
                      const first = visibleModels[0]
                      if (modelPickerOpen && first !== undefined && !models.some(model => model.id === newModelId)) {
                        chooseModel(first)
                        return
                      }
                      addSelectedModel()
                    }}
                  />
                  {modelPickerOpen
                    ? (
                      <div className="ru-tts-modelOptions" id="ru-tts-model-options" role="listbox" aria-label={t('modelAddLabel')}>
                        {modelsError === null ? null : (
                          <p className="ru-tts-modelOptionEmpty" role="status">
                            {t('modelCatalogUnavailable')}
                            <span className="ru-tts-modelOptionError">{modelsError}</span>
                          </p>
                        )}
                        {visibleModels.length === 0 && modelsError === null
                          ? <p className="ru-tts-modelOptionEmpty">{t('modelNoMatches')}</p>
                          : null}
                        {visibleModels.map(model => (
                          <button
                            key={`${model.provider}:${model.id}`}
                            type="button"
                            role="option"
                            aria-selected={model.id === newModelId}
                            className={model.id === newModelId ? 'ru-tts-modelOption ru-tts-modelOptionActive' : 'ru-tts-modelOption'}
                            onMouseDown={(event) => { event.preventDefault(); chooseModel(model) }}
                          >
                            <span className="ru-tts-modelOptionName">{model.name}</span>
                            <span className="ru-tts-modelOptionMeta">
                              <code>{model.id}</code>{` · ${model.providerName}`}
                            </span>
                          </button>
                        ))}
                      </div>
                    )
                    : null}
                </div>
                <button type="button" className="ru-tts-bundleButton" disabled={disabled || !canAddModel} onClick={addSelectedModel}>
                  {t('modelAddAction')}
                </button>
              </div>
            </div>
            <button
              type="button"
              className="ru-tts-bundleButton"
              disabled={disabled || selectedKey === MODEL_MAP_DEFAULT_KEY}
              onClick={removeSelectedModel}
            >
              {t('modelRemove')}
            </button>
          </div>
          <p className="ru-tts-readingHint">{t('modelAddHint')}</p>
          <p className="ru-tts-readingHint">{t('modelEditHint')}</p>
          {choice('voice', t('voice'), t('voiceHint'), 'voice', voices, selectedEntry.voice,
            (voice) => { changeEntry({ voice: voice === '' ? defaultVoice : voice }) }, inheritVoice)}
          {choice('code-block', t('codeBlockLabel'), t('codeBlockHint'), 'codeBlockMode',
            ['brief', 'full'], selectedEntry.codeBlockMode,
            (value) => { changeEntry({ codeBlockMode: value }) })}
          {choice('english', t('englishLabel'), t('englishHint'), 'englishReading',
            ['auto', 'native', 'narrated'], selectedEntry.englishReading,
            (value) => { changeEntry({ englishReading: value }) })}
          {choice('table', t('tableLabel'), t('tableHint'), 'tableMode',
            ['full', 'announce', 'skip'], selectedEntry.tableMode,
            (value) => { changeEntry({ tableMode: value }) })}
          <section className="ru-tts-reading" aria-label={t('playbackSection')}>
            <h3 className="ru-tts-bundleTitle">{t('playbackSection')}</h3>
            <p className="ru-tts-readingHint">{t('playbackHint')}</p>
            <div className="ru-tts-barOptions">
              <label className="ru-tts-option" title={t('rate')}>
                <span className="ru-tts-readingLabel">{t('rate')}</span>
                <input
                  id="ru-tts-playback-rate"
                  className="ru-tts-rate"
                  type="number"
                  inputMode="decimal"
                  min={MIN_RATE}
                  max={MAX_RATE}
                  step={RATE_STEP}
                  aria-label={t('rate')}
                  value={rateDraft}
                  onChange={(event) => { commitRate(event.currentTarget.value) }}
                  onBlur={() => { setRateDraft(rate.toFixed(1)) }}
                />
                <span className="ru-tts-optionSuffix">×</span>
              </label>
              <label className="ru-tts-option" title={t('volume')}>
                <span className="ru-tts-readingLabel">{t('volume')}</span>
                <input
                  id="ru-tts-playback-volume"
                  className="ru-tts-volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  aria-label={t('volume')}
                  value={volume}
                  onChange={(event) => { setVolume(clampVolume(Number(event.currentTarget.value))) }}
                />
              </label>
            </div>
          </section>
        </Expander>
        <DictionaryEditor
          value={state.dictionary.text}
          disabled={disabled}
          onChange={(text: string) => { edit('dictionary', text) }}
          t={t}
        />
        <Expander title={t('cacheSection')} hint={t('cacheHint')}>
          {field('cache-age-days', t('cacheMaxAgeDays'), t('cacheMaxAgeDaysHint'), 'cacheMaxAgeDays', true)}
          <SettingsValueField
            id="ru-tts-cache-max-bytes"
            label={t('cacheMaxBytes')}
            hint={t('cacheMaxBytesHint')}
            overriddenLabel={t('overridden')}
            resetLabel={t('reset')}
            invalidLabel={t('invalidNumber')}
            disabled={disabled}
            numeric
            {...budgetField}
            onEdit={(text: string) => { edit('cacheMaxBytes', mibToBytesText(text)) }}
            onReset={() => { resetField('cacheMaxBytes') }}
          />
          <p className="ru-tts-cacheUsage" role="status">
            {t('cacheUsage')}: {state.cacheStats.files} {t('cacheFiles')} · {(state.cacheStats.bytes / (1024 * 1024)).toFixed(1)} MiB
          </p>
          {cacheFailure === null ? null : <p className="ru-tts-fieldError" role="status">{t('cacheClearFailed')} {cacheFailure.message}</p>}
          <button type="button" className="ru-tts-buttonLabeled" disabled={clearing} onClick={clear}>
            {clearing ? t('cacheClearing') : t('cacheClear')}
          </button>
        </Expander>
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
      </SettingsForm>
      <section className="ru-tts-audition" aria-label={t('audition')}>
        <label className="ru-tts-choice" htmlFor="ru-tts-sample">
          <span>{t('auditionSampleLabel')}</span>
          <input
            id="ru-tts-sample"
            className="ru-tts-dictionaryInput ru-tts-auditionInput"
            value={sampleText}
            maxLength={500}
            disabled={auditioning}
            placeholder={AUDITION_TEXT}
            onChange={(event) => { setSampleText(event.currentTarget.value) }}
          />
          <small>{t('auditionSampleHint')}</small>
        </label>
        <button type="button" className="ru-tts-buttonLabeled" disabled={auditioning} onClick={audition}>
          {auditioning ? t('auditioning') : t('audition')}
        </button>
        <p className="ru-tts-auditionHint">{t('auditionHint')}</p>
        {failureKey !== null ? <p className="ru-tts-fieldError" role="status">{t(failureKey)}</p> : null}
      </section>
    </>
  )
}
