/**
 * Typed props of this plugin's slot entries.

 * @module dsh-ru-tts/client/slots
 */

import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only merges for the two declared seats and their standard hooks.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { TtsSynthesizeRequest } from '../settings.ts'
import type {} from './locales.ts'
import type { TtsSettingsInjected } from './settings-controller.ts'

export type { TtsSettingsInjected, TtsSettingsState } from './settings-controller.ts'

/** Business verbs injected into one message's speak action. */
export interface SpeakActionInjected {
  ensureStatus(): void
  synthesize(request: TtsSynthesizeRequest): Promise<Blob>
}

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
  & InjectFace<TtsSettingsInjected>
  & PropsLocale<'settings.ru-tts'>
