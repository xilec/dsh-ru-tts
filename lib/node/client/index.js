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
import { RU_TTS_NAMESPACE, RU_TTS_PACKAGE_KEY } from "../settings.js";
import { CardWithLocale } from "./CardWithLocale.js";
import { en, NS, zh } from "./locales.js";
import { SpeakAction } from "./SpeakAction.js";
import { SpeakOverlays } from "./SpeakOverlays.js";
import { SpeechDock } from "./SpeechDock.js";
import { TtsSettingsController } from "./settings-controller.js";
import { documentAddress, documentTitle } from "./document-config.js";
import { DocumentControl } from "./DocumentControl.js";
import { DocumentDock } from "./DocumentDock.js";
import { DocumentMenuIcon } from "./DocumentMenuIcon.js";
import { DOCUMENT_MENU_ICON, documentMenuActions } from "./context-menu.js";
import { documentSpeech, workspaceReader } from "./document-speech.js";
import { ensureTtsStatus } from "./status.js";
import { injectStyles } from "./styles.js";
import { registerSlot, withServices } from "./registration.js";
import { speechSession } from "./speech-session.js";
import { clearHighlightPaint } from "./word-highlight.js";
/** Required client services. */
export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session'];
/** The lazy engine-status probe injected into every speak seat. */
const injectStatus = () => ({ ensureStatus: () => { void ensureTtsStatus(); } });
/** Slots DSH declares outside this package's build typings. */
const DOCUMENT_ACTIONS_SLOT = 'sidebar.right.tab.document.actions';
const OVERLAY_SLOT = 'shell.overlay';
const CONTEXT_MENU_ICON_SLOT = 'contextMenu.icon';
/** Register the card and the speak action. */
export function apply(ctx) {
    ctx.effect(() => injectStyles(), 'dsh-ru-tts: styles');
    ctx.effect(() => {
        // A hot-reloaded bundle must not inherit a paint from the previous one.
        clearHighlightPaint();
        return () => { speechSession.disposeHighlight(); };
    }, 'dsh-ru-tts: highlight paint');
    ctx.effect(() => {
        try {
            return ctx.locale.register(NS, { en, zh });
        }
        catch (error) {
            // The host may have seeded the namespace from the package locale assets
            // before this client entry mounts. Translation keys are identical.
            if (!(error instanceof Error) || !/already has locale/.test(error.message))
                throw error;
            return () => { };
        }
    }, 'dsh-ru-tts: locale');
    const t = ctx.locale.bind(NS);
    const controller = new TtsSettingsController(ctx.configForms.get(RU_TTS_NAMESPACE));
    /** Read the Host's routable model catalog for the Add model picker. */
    const listModels = async () => {
        try {
            // DSH 0.2.3-alpha.4 moved the catalog to the `models` Remote namespace;
            // alpha.3 serves it from `session`. The namespaces are read through the
            // reflector so one build supports both runtimes.
            const remote = ctx.remote;
            const models = ctx.reflect.get('remote.models');
            const call = models?.catalog ?? remote.session?.modelCatalog;
            if (call === undefined)
                return { models: [], error: 'the model catalog is unavailable on this runtime' };
            const catalog = await call.call(models ?? remote.session);
            if (!catalog.ok)
                return { models: [], error: `${catalog.error.code}: ${catalog.error.message}` };
            return {
                error: null,
                models: catalog.value.groups.flatMap(group => group.models.map(model => ({
                    provider: group.id,
                    providerName: group.name,
                    id: model.id,
                    name: model.name,
                }))),
            };
        }
        catch (error) {
            return { models: [], error: error instanceof Error ? error.message : String(error) };
        }
    };
    ctx.effect(() => ctx.configForms.whileServed([RU_TTS_NAMESPACE], () => {
        const off = ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
            name: 'plugins.bundle.config',
            key: RU_TTS_PACKAGE_KEY,
            locale: NS,
            inject: () => ({ ...controller.inject(), listModels }),
        }, CardWithLocale));
        return () => { off(); };
    }), 'dsh-ru-tts: configuration card');
    ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
        name: 'conversation.chat.assistant-actions',
        id: 'ru-tts',
        order: 20,
        locale: NS,
        inject: injectStatus,
    }, SpeakAction));
    // One overlay manager for the whole Session: a flat speak button on every
    // visible answer, anchored where the text starts.
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'ru-tts-overlays',
        order: 21,
        locale: NS,
        inject: injectStatus,
    }, SpeakOverlays));
    // One session-wide dock in the full-width row above the composer.
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'ru-tts-player',
        order: 20,
        locale: NS,
    }, SpeechDock));
    // The document surfaces: a read-aloud control over every text preview and one
    // player pinned to the bottom of the right Sidebar. Both slots belong to DSH
    // packages this one does not build against, so the registration travels
    // through the narrow casts above; the browser suite checks them live.
    registerSlot(ctx, DOCUMENT_ACTIONS_SLOT, {
        name: DOCUMENT_ACTIONS_SLOT, id: 'ru-tts-document', order: 10, locale: NS,
    }, DocumentControl);
    registerSlot(ctx, OVERLAY_SLOT, {
        name: OVERLAY_SLOT, id: 'ru-tts-document-dock', order: 20, locale: NS,
    }, DocumentDock);
    registerSlot(ctx, CONTEXT_MENU_ICON_SLOT, {
        name: CONTEXT_MENU_ICON_SLOT, key: DOCUMENT_MENU_ICON,
    }, DocumentMenuIcon);
    // The file menu needs the menu registry and the Sidebar navigation; without
    // either, the corner control and the player still work.
    withServices(ctx, ['contextMenus', 'sidebarRight'], (child) => {
        const faces = child;
        const menus = faces.contextMenus;
        const sidebar = faces.sidebarRight;
        if (menus === undefined || sidebar === undefined)
            return;
        child.effect(() => menus.register({
            id: 'ru-tts.document',
            target: 'file',
            order: 150,
            resolve: (target, signal) => {
                if (signal.aborted)
                    return [];
                return documentMenuActions(target, {
                    isActive: (sessionId, path) => documentSpeech.isActive(sessionId, path),
                    stop: () => { documentSpeech.stop(); },
                    open: (sessionId, path) => {
                        try {
                            sidebar.openResourceIn(sessionId, documentAddress(sessionId, path), { destination: 'sidebar' });
                        }
                        catch {
                            // An address no Sidebar type opens still leaves the take to a panel
                            // that is already there; the player reports what it cannot do.
                        }
                    },
                    start: (sessionId, path) => {
                        void documentSpeech.start({ sessionId, path, title: documentTitle(path) });
                    },
                }, { read: t('docRead'), stop: t('docStop') });
            },
        }), 'dsh-ru-tts: file context menu');
    });
    // The document reader is the Session-authorized workspace face, mounted by
    // its own Remote namespace; until it is there a take names what it lacks. The
    // take store is a page singleton, so the mount stays for the page's lifetime.
    withServices(ctx, ['remote.workspaceFiles'], (child) => {
        const files = child.remote?.workspaceFiles;
        if (files === undefined)
            return;
        documentSpeech.useReader(workspaceReader(files));
    });
}
//# sourceMappingURL=index.js.map