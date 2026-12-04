/**
 * Local speech synthesis, browser half.
 *
 * Three contributions: the configuration card, a speak action on every
 * finalized assistant message and the session-level speech dock above the
 * composer. The dock owns the only player surface.

 * @module dsh-ru-tts/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only merges for ctx.locale, ctx.configForms and ctx.slots.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the `remote.session.modelCatalog` ClientRemote merge.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelCatalogView } from './model-options.ts'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { RU_TTS_NAMESPACE, RU_TTS_PACKAGE_KEY } from '../settings.ts'
import type { TtsSettings } from '../settings.ts'
import { requestSpeech } from './api.ts'
import { BundleConfigCard } from './BundleConfigCard.tsx'
import { en, NS, zh } from './locales.ts'
import { SpeakAction } from './SpeakAction.tsx'
import { SpeakStartAction } from './SpeakStartAction.tsx'
import { SpeechDock } from './SpeechDock.tsx'
import { TtsSettingsController } from './settings-controller.ts'

import type { BundleConfigCardProps, SpeakActionProps, SpeechDockProps } from './slots.ts'

import { ensureTtsStatus } from './status.ts'
import { injectStyles } from './styles.ts'

export type { BundleConfigCardProps, SpeakActionProps, SpeechDockProps }


/** Required client services. */
export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session']

/** Register the card and the speak action. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => injectStyles(), 'dsh-ru-tts: styles')
  ctx.effect(() => {
    try {
      return ctx.locale.register(NS, { en, zh })
    } catch (error) {
      // The host may have seeded the namespace from the package locale assets
      // before this client entry mounts. Translation keys are identical.
      if (!(error instanceof Error) || !/already has locale/.test(error.message)) throw error
      return () => {}
    }
  }, 'dsh-ru-tts: locale')
  const t = ctx.locale.bind(NS)

  const controller = new TtsSettingsController(ctx.configForms.get<TtsSettings>(RU_TTS_NAMESPACE))

  /** Read the Host's routable model catalog for the Add model picker. */
  const listModels = async (): Promise<ModelCatalogView> => {
    try {
      const catalog = await ctx.remote.session.modelCatalog() as
        | { ok: true; value: { groups: readonly { id: string; name: string; models: readonly { id: string; name: string }[] }[] } }
        | { ok: false; error: { code: string; message: string } }
      if (!catalog.ok) return { models: [], error: `${catalog.error.code}: ${catalog.error.message}` }
      return {
        error: null,
        models: catalog.value.groups.flatMap(group => group.models.map(model => ({
          provider: group.id,
          providerName: group.name,
          id: model.id,
          name: model.name,
        }))),
      }
    } catch (error) {
      return { models: [], error: error instanceof Error ? error.message : String(error) }
    }
  }


  ctx.effect(
    () => ctx.configForms.whileServed([RU_TTS_NAMESPACE], () => {
      const off = ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
        {
          name: 'plugins.bundle.config',
          key: RU_TTS_PACKAGE_KEY,
          locale: NS,
          inject: () => ({ ...controller.inject(), listModels }),
        },
        BundleConfigCard,
      ))
      return () => { off() }
    }),
    'dsh-ru-tts: configuration card',
  )

  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register(
    {
      name: 'conversation.chat.assistant-actions',
      id: 'ru-tts',
      order: 20,
      locale: NS,
      inject: () => ({
        ensureStatus: () => { void ensureTtsStatus() },
        synthesize: requestSpeech,
      }),
    },
    SpeakAction,
  ))

  // Compact icon on the turn's completion row, inert until the answer ends.
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register(
    {
      name: 'conversation.chat.assistant-actions',
      id: 'ru-tts-start',
      order: 19,
      locale: NS,
      inject: () => ({
        ensureStatus: () => { void ensureTtsStatus() },
        synthesize: requestSpeech,
      }),
    },
    SpeakStartAction,
  ))

  // One session-wide dock in the full-width row above the composer.
  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
    {
      name: 'conversation.input.dock',
      id: 'ru-tts-player',
      order: 20,
      locale: NS,
    },
    SpeechDock,
  ))
}

