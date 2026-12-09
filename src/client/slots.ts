/**
 * Typed props of this plugin's slot entries.

 * @module dsh-ru-tts/client/slots
 */

import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only merges for the two declared seats and their standard hooks.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from './locales.ts'
import type { TtsSettingsInjected } from './settings-controller.ts'
import type { ModelCatalogView } from './model-options.ts'

/** Injected face of the configuration card: settings plus the model catalog. */
export interface BundleConfigCardInjected extends TtsSettingsInjected {
  /** Read the Host's routable model catalog for the Add model picker. */
  listModels: () => Promise<ModelCatalogView>
}

export type { TtsSettingsInjected, TtsSettingsState } from './settings-controller.ts'

/** The lazy status probe shared by every speak surface. */
export interface SpeakStatusInjected {
  ensureStatus(): void
}

/** Business verbs injected into one message's speak action. */
export type SpeakActionInjected = SpeakStatusInjected

/** Full props of the answer overlay layer. */
export type SpeakOverlayProps =
  PropsRuntime<'conversation.input.dock'>
  & InjectFace<SpeakStatusInjected>
  & PropsLocale<'settings.ru-tts'>

/** Full props of the speak action. */
export type SpeakActionProps =
  PropsRuntime<'conversation.chat.assistant-actions'>
  & InjectFace<SpeakActionInjected>
  & PropsLocale<'settings.ru-tts'>


/** Full props of the full-width speech dock above the composer. */
export type SpeechDockProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'settings.ru-tts'>

/** Full props of the configuration card. */
export type BundleConfigCardProps =
  PropsRuntime<'plugins.bundle.config'>
  & InjectFace<BundleConfigCardInjected>
  & PropsLocale<'settings.ru-tts'>
