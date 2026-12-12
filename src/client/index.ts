/**
 * Local speech synthesis, browser half.
 *
 * Four contributions: the configuration card, a speak action on every
 * finalized assistant message, a flat speak overlay at the start of every
 * visible answer and the session-level speech dock above the composer. The
 * dock owns the only player surface.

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
import { CardWithLocale } from './CardWithLocale.tsx'
import { en, NS, zh } from './locales.ts'
import { SpeakAction } from './SpeakAction.tsx'
import { SpeakOverlays } from './SpeakOverlays.tsx'
import { SpeechDock } from './SpeechDock.tsx'
import { TtsSettingsController } from './settings-controller.ts'

import type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps } from './slots.ts'

import { ensureTtsStatus } from './status.ts'
import { injectStyles } from './styles.ts'
import { speechSession } from './speech-session.ts'
import { clearHighlightPaint } from './word-highlight.ts'

export type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps }


/** Required client services. */
export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session']
/** The lazy engine-status probe injected into every speak seat. */
const injectStatus = () => ({ ensureStatus: () => { void ensureTtsStatus() } })

/** Register the card and the speak action. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => injectStyles(), 'dsh-ru-tts: styles')
  ctx.effect(() => {
    // A hot-reloaded bundle must not inherit a paint from the previous one.
    clearHighlightPaint()
    return () => { speechSession.disposeHighlight() }
  }, 'dsh-ru-tts: highlight paint')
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
      // DSH 0.2.3-alpha.4 moved the catalog to the `models` Remote namespace;
      // alpha.3 serves it from `session`. The namespaces are read through the
      // reflector so one build supports both runtimes.
      const remote = ctx.remote as unknown as {
        session?: { modelCatalog?: () => Promise<unknown> }
      }
      const models = ctx.reflect.get('remote.models') as
        | { catalog?: () => Promise<unknown> }
        | undefined
      const call = models?.catalog ?? remote.session?.modelCatalog
      if (call === undefined) return { models: [], error: 'the model catalog is unavailable on this runtime' }
      const catalog = await call.call(models ?? remote.session) as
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
        CardWithLocale,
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
      inject: injectStatus,
    },
    SpeakAction,
  ))

  // One overlay manager for the whole Session: a flat speak button on every
  // visible answer, anchored where the text starts.
  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
    {
      name: 'conversation.input.dock',
      id: 'ru-tts-overlays',
      order: 21,
      locale: NS,
      inject: injectStatus,
    },
    SpeakOverlays,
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

