/**
 * Local speech synthesis, browser half.
 *
 * Contributions: the configuration card, a speak action on every finalized
 * assistant message, a flat speak overlay at the start of every visible answer,
 * the session-level speech dock above the composer, and the document seats -
 * a corner control over a .txt/.md preview, a `file` context-menu entry and the
 * card pinned to the right Sidebar's panel. The docks own the player surfaces.
 *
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
import { documentAddress, documentTitle } from './document-config.ts'
import { DocumentControl } from './DocumentControl.tsx'
import { DocumentDock } from './DocumentDock.tsx'
import { DocumentMenuIcon } from './DocumentMenuIcon.tsx'
import { DOCUMENT_MENU_ICON, documentMenuActions } from './context-menu.ts'
import type { DocumentMenuAction, DocumentMenuTarget } from './context-menu.ts'
import { documentSpeech, workspaceReader } from './document-speech.ts'
import type { WorkspaceFilesFace } from './document-text.ts'

import type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps } from './slots.ts'

import { ensureTtsStatus } from './status.ts'
import { injectStyles } from './styles.ts'
import { registerSlot, withServices } from './registration.ts'
import { speechSession } from './speech-session.ts'
import { clearHighlightPaint } from './word-highlight.ts'

export type { BundleConfigCardProps, SpeakActionProps, SpeakOverlayProps, SpeechDockProps }


/** Required client services. */
export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session']
/** The lazy engine-status probe injected into every speak seat. */
const injectStatus = () => ({ ensureStatus: () => { void ensureTtsStatus() } })
/** Slots DSH declares outside this package's build typings. */
const DOCUMENT_ACTIONS_SLOT = 'sidebar.right.tab.document.actions'
const OVERLAY_SLOT = 'shell.overlay'
const CONTEXT_MENU_ICON_SLOT = 'contextMenu.icon'

/** The `contextMenus` service this package has no typings for. */
interface ContextMenusService {
  register(contribution: {
    readonly id: string
    readonly target: 'file'
    readonly order?: number | undefined
    readonly resolve: (target: DocumentMenuTarget, signal: AbortSignal) => readonly DocumentMenuAction[]
  }): () => void
}

/** The `sidebarRight` service this package has no typings for. */
interface SidebarRightService {
  openResourceIn(
    sessionId: string,
    address: string,
    options?: { readonly destination?: 'sidebar' | 'float' | undefined },
  ): void
}

/** Client services reached without their typings, optional on a runtime without them. */
interface DocumentClientFaces {
  readonly contextMenus?: ContextMenusService | undefined
  readonly sidebarRight?: SidebarRightService | undefined
  readonly remote?: { readonly workspaceFiles?: WorkspaceFilesFace | undefined } | undefined
}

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
  // The document surfaces: a read-aloud control over every text preview and one
  // player pinned to the bottom of the right Sidebar. Both slots belong to DSH
  // packages this one does not build against, so the registration travels
  // through the narrow casts above; the browser suite checks them live.
  registerSlot(ctx, DOCUMENT_ACTIONS_SLOT, {
    name: DOCUMENT_ACTIONS_SLOT, id: 'ru-tts-document', order: 10, locale: NS,
  }, DocumentControl)
  registerSlot(ctx, OVERLAY_SLOT, {
    name: OVERLAY_SLOT, id: 'ru-tts-document-dock', order: 20, locale: NS,
  }, DocumentDock)
  registerSlot(ctx, CONTEXT_MENU_ICON_SLOT, {
    name: CONTEXT_MENU_ICON_SLOT, key: DOCUMENT_MENU_ICON,
  }, DocumentMenuIcon)

  // The file menu needs the menu registry and the Sidebar navigation; without
  // either, the corner control and the player still work.
  withServices(ctx, ['contextMenus', 'sidebarRight'], (child) => {
    const faces = child as unknown as DocumentClientFaces
    const menus = faces.contextMenus
    const sidebar = faces.sidebarRight
    if (menus === undefined || sidebar === undefined) return
    child.effect(() => menus.register({
      id: 'ru-tts.document',
      target: 'file',
      order: 150,
      resolve: (target, signal) => {
        if (signal.aborted) return []
        return documentMenuActions(target, {
          isActive: (sessionId, path) => documentSpeech.isActive(sessionId, path),
          stop: () => { documentSpeech.stop() },
          open: (sessionId, path) => {
            try {
              sidebar.openResourceIn(sessionId, documentAddress(sessionId, path), { destination: 'sidebar' })
            } catch {
              // An address no Sidebar type opens still leaves the take to a panel
              // that is already there; the player reports what it cannot do.
            }
          },
          start: (sessionId, path) => {
            void documentSpeech.start({ sessionId, path, title: documentTitle(path) })
          },
        }, { read: t('docRead'), stop: t('docStop') })
      },
    }), 'dsh-ru-tts: file context menu')
  })

  // The document reader is the Session-authorized workspace face, mounted by
  // its own Remote namespace; until it is there a take names what it lacks. The
  // take store is a page singleton, so the mount stays for the page's lifetime.
  withServices(ctx, ['remote.workspaceFiles'], (child) => {
    const files = (child as unknown as DocumentClientFaces).remote?.workspaceFiles
    if (files === undefined) return
    documentSpeech.useReader(workspaceReader(files))
  })
}

