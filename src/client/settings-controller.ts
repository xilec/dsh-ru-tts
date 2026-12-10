/**
 * Staged settings form behind the Plugins-page card. Every field is a path,
 * a choice or a budget; the readiness banner comes from the status mirror.
 * @module dsh-ru-tts/client/settings-controller
 */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsNumberField, settingsTextField,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SettingsFieldState, SettingsFormScope, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import type { CacheStats, TtsEngine, TtsSettings, TtsSynthesizeRequest, TtsVoice } from '../settings.ts'
import { normalizeEngine } from '../settings.ts'

import { clearAudioCache, requestSpeech } from './api.ts'
import { savedVoiceFor } from '../model-voice-map.ts'
import { refreshTtsStatus, ttsStatusStore } from './status.ts'

/** Editable field names. */
export type TtsSettingsField = keyof TtsSettings

/** Projection rendered by the card. */
export interface TtsSettingsState extends SettingsFormShell {
  /** Engine selection (`gigaedge` or `teratts`). */
  engine: SettingsFieldState
  servicePath: SettingsFieldState
  bundlePath: SettingsFieldState
  onnxRuntimePath: SettingsFieldState
  voice: SettingsFieldState
  /** Model voice map as compact JSON. */
  modelVoiceMap: SettingsFieldState
  codeBlockMode: SettingsFieldState
  englishReading: SettingsFieldState
  tableMode: SettingsFieldState
  /** Pronunciation-dictionary JSON. */
  dictionary: SettingsFieldState

  maxChars: SettingsFieldState
  timeoutMs: SettingsFieldState
  bundleUrl: SettingsFieldState
  accentUrl: SettingsFieldState
  /** Age limit for cached takes, in days. */
  cacheMaxAgeDays: SettingsFieldState
  /** Byte budget for cached takes. */
  cacheMaxBytes: SettingsFieldState
  /** Host-reported cache usage. */
  cacheStats: CacheStats
  /** The Host reached the sidecar and got a description. */
  available: boolean
  /** `manifest.json` exists at the resolved bundle path. */
  bundleInstalled: boolean
  ready: boolean
  detail: string | null
  voices: TtsVoice[]
}


/** Face injected into the card's slot entry. */
export interface TtsSettingsInjected {
  hooks: { form: SnapshotStore<TtsSettingsState> }
  edit(field: TtsSettingsField, text: string): void
  resetField(field: TtsSettingsField): void
  /** Save staged values; resolves after the accepted section is read again. */
  save(): Promise<void>
  /** Engine the Host currently accepts, not the staged selector value. */
  acceptedEngine(): TtsEngine
  discard(): void
  /** Voice of a map entry from the accepted settings, never from a staged draft. */
  savedVoiceFor(model: string): string
  synthesize(request: TtsSynthesizeRequest): Promise<Blob>
  /** Delete cached takes and refresh the displayed usage. */
  clearCache(): Promise<void>
}

const FIELDS = [
  settingsTextField('engine'),
  settingsTextField('servicePath'),
  settingsTextField('bundlePath'),
  settingsTextField('onnxRuntimePath'),
  settingsTextField('voice'),
  settingsTextField('modelVoiceMap'),
  settingsTextField('codeBlockMode'),
  settingsTextField('englishReading'),
  settingsTextField('tableMode'),
  settingsTextField('dictionary'),
  settingsNumberField('cacheMaxAgeDays'),
  settingsNumberField('cacheMaxBytes'),
  settingsNumberField('maxChars'),

  settingsNumberField('timeoutMs'),
  settingsTextField('bundleUrl'),
  settingsTextField('accentUrl'),
]

/** Bridge the `ru-tts` configuration namespace onto the card. */
export class TtsSettingsController {
  private readonly form: SettingsFormModel<TtsSettings>
  private readonly store: SnapshotStore<TtsSettingsState>
  private readonly status = ttsStatusStore()
  private readonly unsubscribe: () => void

  constructor(private readonly scope: SettingsFormScope<TtsSettings>) {
    this.form = new SettingsFormModel(scope, FIELDS, [])
    this.store = this.form.bind(() => this.projection())
    this.unsubscribe = this.status.subscribe(() => this.store.set(this.projection()))
    void refreshTtsStatus()
  }

  /** The slot's injected face. */
  inject(): TtsSettingsInjected {
    const actions = this.form.actions()
    return {
      hooks: { form: this.store },
      edit: (field, text) => { actions.edit(field, text) },
      resetField: field => actions.resetField(field),
      save: () => this.form.save().then(() => refreshTtsStatus(), () => refreshTtsStatus()),
      discard: () => actions.discard(),
      acceptedEngine: () => normalizeEngine(this.scope.getSnapshot().value?.engine),
      savedVoiceFor: model => savedVoiceFor(this.scope.getSnapshot().value, model),
      synthesize: request => requestSpeech(request),
      clearCache: async () => {
        try {
          await clearAudioCache()
        } finally {
          await refreshTtsStatus()
        }
      },
    }
  }

  /** Release the form and its status subscription. */
  dispose(): void {
    this.unsubscribe()
    this.form.dispose()
  }

  private projection(): TtsSettingsState {
    const status = this.status.getSnapshot()
    return {
      ...this.form.shell(),
      engine: this.form.field('engine'),
      servicePath: this.form.field('servicePath'),
      bundlePath: this.form.field('bundlePath'),
      onnxRuntimePath: this.form.field('onnxRuntimePath'),
      voice: this.form.field('voice'),
      modelVoiceMap: this.form.field('modelVoiceMap'),
      codeBlockMode: this.form.field('codeBlockMode'),
      englishReading: this.form.field('englishReading'),
      tableMode: this.form.field('tableMode'),
      dictionary: this.form.field('dictionary'),
      maxChars: this.form.field('maxChars'),

      timeoutMs: this.form.field('timeoutMs'),
      bundleUrl: this.form.field('bundleUrl'),
      accentUrl: this.form.field('accentUrl'),
      cacheMaxAgeDays: this.form.field('cacheMaxAgeDays'),
      cacheMaxBytes: this.form.field('cacheMaxBytes'),
      cacheStats: status.cache,
      available: status.available,
      bundleInstalled: status.bundleInstalled,
      ready: status.ready,
      detail: status.detail,
      voices: status.voices,
    }

  }
}
