/**
 * Local speech synthesis, browser half.
 *
 * Three contributions: the configuration card, a speak action on every
 * finalized assistant message and the session-level speech dock above the
 * composer. The dock owns the only player surface.

 * @module dsh-ru-tts/client
 */
import { RU_TTS_NAMESPACE, RU_TTS_PACKAGE_KEY } from "../settings.js";
import { requestSpeech } from "./api.js";
import { CardWithLocale } from "./CardWithLocale.js";
import { en, NS, zh } from "./locales.js";
import { SpeakAction } from "./SpeakAction.js";
import { SpeakStartAction } from "./SpeakStartAction.js";
import { SpeechDock } from "./SpeechDock.js";
import { TtsSettingsController } from "./settings-controller.js";
import { ensureTtsStatus } from "./status.js";
import { injectStyles } from "./styles.js";
/** Required client services. */
export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session'];
/** Register the card and the speak action. */
export function apply(ctx) {
    ctx.effect(() => injectStyles(), 'dsh-ru-tts: styles');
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
        inject: () => ({
            ensureStatus: () => { void ensureTtsStatus(); },
            synthesize: requestSpeech,
        }),
    }, SpeakAction));
    // Compact icon on the turn's completion row, inert until the answer ends.
    ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
        name: 'conversation.chat.assistant-actions',
        id: 'ru-tts-start',
        order: 19,
        locale: NS,
        inject: () => ({
            ensureStatus: () => { void ensureTtsStatus(); },
            synthesize: requestSpeech,
        }),
    }, SpeakStartAction));
    // One session-wide dock in the full-width row above the composer.
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'ru-tts-player',
        order: 20,
        locale: NS,
    }, SpeechDock));
}
//# sourceMappingURL=index.js.map