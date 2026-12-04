/**
 * Local speech synthesis, browser half.
 *
 * Two contributions: the plugin's configuration card on the Plugins page and
 * one speak action on every finalized assistant message. No dock, no separate
 * player surface, no dictionary or cache controls live here.
 * @module dsh-ru-tts/client
 */
import { RU_TTS_NAMESPACE, RU_TTS_PACKAGE_KEY } from "../settings.js";
import { requestSpeech } from "./api.js";
import { BundleConfigCard } from "./BundleConfigCard.js";
import { en, NS } from "./locales.js";
import { SpeakAction } from "./SpeakAction.js";
import { TtsSettingsController } from "./settings-controller.js";
import { ensureTtsStatus } from "./status.js";
import { injectStyles } from "./styles.js";
/** Required client services. */
export const inject = ['slots', 'locale', 'configForms'];
/** Register the card and the speak action. */
export function apply(ctx) {
    ctx.effect(() => injectStyles(), 'dsh-ru-tts: styles');
    ctx.effect(() => ctx.locale.register(NS, 'en', en), 'dsh-ru-tts: locale');
    const t = ctx.locale.bind(NS);
    const controller = new TtsSettingsController(ctx.configForms.get(RU_TTS_NAMESPACE));
    ctx.effect(() => () => { controller.dispose(); }, 'dsh-ru-tts: settings form');
    ctx.effect(() => ctx.configForms.whileServed([RU_TTS_NAMESPACE], () => {
        const off = ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
            name: 'plugins.bundle.config',
            key: RU_TTS_PACKAGE_KEY,
            locale: NS,
            inject: () => controller.inject(),
        }, BundleConfigCard));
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
}
//# sourceMappingURL=index.js.map