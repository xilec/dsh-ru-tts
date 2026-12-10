/**
 * Staged settings form behind the Plugins-page card. Every field is a path,
 * a choice or a budget; the readiness banner comes from the status mirror.
 * @module dsh-ru-tts/client/settings-controller
 */
import { SettingsFormModel, settingsNumberField, settingsTextField, } from '@deepseek-ai/dsh-client-ui-primitives';
import { normalizeEngine } from "../settings.js";
import { clearAudioCache, requestSpeech } from "./api.js";
import { savedVoiceFor } from "../model-voice-map.js";
import { refreshTtsStatus, ttsStatusStore } from "./status.js";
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
];
/** Bridge the `ru-tts` configuration namespace onto the card. */
export class TtsSettingsController {
    scope;
    form;
    store;
    status = ttsStatusStore();
    unsubscribe;
    constructor(scope) {
        this.scope = scope;
        this.form = new SettingsFormModel(scope, FIELDS, []);
        this.store = this.form.bind(() => this.projection());
        this.unsubscribe = this.status.subscribe(() => this.store.set(this.projection()));
        void refreshTtsStatus();
    }
    /** The slot's injected face. */
    inject() {
        const actions = this.form.actions();
        return {
            hooks: { form: this.store },
            edit: (field, text) => { actions.edit(field, text); },
            resetField: field => actions.resetField(field),
            save: () => this.form.save().then(() => refreshTtsStatus(), () => refreshTtsStatus()),
            discard: () => actions.discard(),
            acceptedEngine: () => normalizeEngine(this.scope.getSnapshot().value?.engine),
            savedVoiceFor: model => savedVoiceFor(this.scope.getSnapshot().value, model),
            synthesize: request => requestSpeech(request),
            clearCache: async () => {
                try {
                    await clearAudioCache();
                }
                finally {
                    await refreshTtsStatus();
                }
            },
        };
    }
    /** Release the form and its status subscription. */
    dispose() {
        this.unsubscribe();
        this.form.dispose();
    }
    projection() {
        const status = this.status.getSnapshot();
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
        };
    }
}
//# sourceMappingURL=settings-controller.js.map