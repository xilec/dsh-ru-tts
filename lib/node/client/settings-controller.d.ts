/**
 * Staged settings form behind the Plugins-page card. Every field is a path,
 * a choice or a budget; the readiness banner comes from the status mirror.
 * @module dsh-ru-tts/client/settings-controller
 */
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store';
import type { SettingsFieldState, SettingsFormScope, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives';
import type { CacheStats, TtsEngine, TtsSettings, TtsSynthesizeRequest, TtsVoice } from '../settings.ts';
/** Editable field names. */
export type TtsSettingsField = keyof TtsSettings;
/** Projection rendered by the card. */
export interface TtsSettingsState extends SettingsFormShell {
    /** Engine selection (`gigaedge` or `teratts`). */
    engine: SettingsFieldState;
    servicePath: SettingsFieldState;
    bundlePath: SettingsFieldState;
    onnxRuntimePath: SettingsFieldState;
    voice: SettingsFieldState;
    /** Model voice map as compact JSON. */
    modelVoiceMap: SettingsFieldState;
    codeBlockMode: SettingsFieldState;
    englishReading: SettingsFieldState;
    tableMode: SettingsFieldState;
    /** Pronunciation-dictionary JSON. */
    dictionary: SettingsFieldState;
    maxChars: SettingsFieldState;
    timeoutMs: SettingsFieldState;
    bundleUrl: SettingsFieldState;
    accentUrl: SettingsFieldState;
    /** Age limit for cached takes, in days. */
    cacheMaxAgeDays: SettingsFieldState;
    /** Byte budget for cached takes. */
    cacheMaxBytes: SettingsFieldState;
    /** Host-reported cache usage. */
    cacheStats: CacheStats;
    /** The Host reached the sidecar and got a description. */
    available: boolean;
    /** `manifest.json` exists at the resolved bundle path. */
    bundleInstalled: boolean;
    ready: boolean;
    detail: string | null;
    voices: TtsVoice[];
}
/** Face injected into the card's slot entry. */
export interface TtsSettingsInjected {
    hooks: {
        form: SnapshotStore<TtsSettingsState>;
    };
    edit(field: TtsSettingsField, text: string): void;
    resetField(field: TtsSettingsField): void;
    /** Save staged values; resolves after the accepted section is read again. */
    save(): Promise<void>;
    /** Engine the Host currently accepts, not the staged selector value. */
    acceptedEngine(): TtsEngine;
    discard(): void;
    /** Voice of a map entry from the accepted settings, never from a staged draft. */
    savedVoiceFor(model: string): string;
    synthesize(request: TtsSynthesizeRequest): Promise<Blob>;
    /** Delete cached takes and refresh the displayed usage. */
    clearCache(): Promise<void>;
}
/** Bridge the `ru-tts` configuration namespace onto the card. */
export declare class TtsSettingsController {
    private readonly scope;
    private readonly form;
    private readonly store;
    private readonly status;
    private readonly unsubscribe;
    constructor(scope: SettingsFormScope<TtsSettings>);
    /** The slot's injected face. */
    inject(): TtsSettingsInjected;
    /** Release the form and its status subscription. */
    dispose(): void;
    private projection;
}
