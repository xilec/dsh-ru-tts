/**
 * Local TeraTTSv2 speech synthesis, Host half.
 *
 * The browser asks what the engine can do (`status`) and what one text sounds
 * like (`synthesize` or a stream). Two routes report and control the bundle
 * download and the derived audio cache. The sidecar stays behind this plugin:
 * the page never spawns it and never sees its protocol.
 * @module dsh-ru-tts
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { TtsSettings } from './settings.ts';
import type { StreamEngineDeps } from './tts.ts';
/** Cordis plugin name (the profile entry id). */
export declare const name = "ru-tts";
/** Live, volatile settings projected into the configuration card. */
export interface Config {
    /** Engine selection (`gigaedge` or `teratts`); the schema fills the default. */
    engine: Volatile<string | undefined>;
    servicePath: Volatile<string | undefined>;
    bundlePath: Volatile<string | undefined>;
    onnxRuntimePath: Volatile<string | undefined>;
    voice: Volatile<string | undefined>;
    /** Model voice map as compact JSON; the card edits it as a list. */
    modelVoiceMap: Volatile<string | undefined>;
    codeBlockMode: Volatile<string | undefined>;
    englishReading: Volatile<string | undefined>;
    tableMode: Volatile<string | undefined>;
    /** JSON array of pronunciation entries. */
    dictionary: Volatile<string | undefined>;
    maxChars: Volatile<number>;
    timeoutMs: Volatile<number>;
    bundleUrl: Volatile<string | undefined>;
    /** Release base URL for the accent component; blank uses its default tag. */
    accentUrl: Volatile<string | undefined>;
    /** Accent variant to install (`int8` or `fp32`); blank uses int8. */
    accentVariant: Volatile<string | undefined>;
    /** Access-age limit for cached takes, in days. */
    cacheMaxAgeDays: Volatile<number>;
    /** Byte budget for cached takes. */
    cacheMaxBytes: Volatile<number>;
}
/** Schemastery schema: every field is volatile so the card can edit it live. */
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    engine: z<string, string, "volatile-defined">;
    servicePath: z<string, string, "volatile-defined">;
    bundlePath: z<string, string, "volatile-defined">;
    onnxRuntimePath: z<string, string, "volatile-defined">;
    voice: z<string, string, "volatile-defined">;
    modelVoiceMap: z<string, string, "volatile-defined">;
    codeBlockMode: z<string, string, "volatile-defined">;
    englishReading: z<string, string, "volatile-defined">;
    tableMode: z<string, string, "volatile-defined">;
    dictionary: z<string, string, "volatile-defined">;
    maxChars: z<number, number, "volatile-defined">;
    timeoutMs: z<number, number, "volatile-defined">;
    bundleUrl: z<string, string, "volatile-defined">;
    accentUrl: z<string, string, "volatile-defined">;
    accentVariant: z<string, string, "volatile-defined">;
    cacheMaxAgeDays: z<number, number, "volatile-defined">;
    cacheMaxBytes: z<number, number, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    engine: z<string, string, "volatile-defined">;
    servicePath: z<string, string, "volatile-defined">;
    bundlePath: z<string, string, "volatile-defined">;
    onnxRuntimePath: z<string, string, "volatile-defined">;
    voice: z<string, string, "volatile-defined">;
    modelVoiceMap: z<string, string, "volatile-defined">;
    codeBlockMode: z<string, string, "volatile-defined">;
    englishReading: z<string, string, "volatile-defined">;
    tableMode: z<string, string, "volatile-defined">;
    dictionary: z<string, string, "volatile-defined">;
    maxChars: z<number, number, "volatile-defined">;
    timeoutMs: z<number, number, "volatile-defined">;
    bundleUrl: z<string, string, "volatile-defined">;
    accentUrl: z<string, string, "volatile-defined">;
    accentVariant: z<string, string, "volatile-defined">;
    cacheMaxAgeDays: z<number, number, "volatile-defined">;
    cacheMaxBytes: z<number, number, "volatile-defined">;
}>>, "plain">;
/**
 * Build the `POST /api/ru-tts/stream` handler.
 *
 * Headers are written on the first PCM frame, so a failure before any audio
 * can still use the synthesize route's JSON error vocabulary. After the first
 * frame the body is raw PCM16 and a later failure only ends the response:
 * no partial stream is presented as complete and nothing is persisted.
 */
export declare function createStreamHandler(settings: () => TtsSettings, deps?: StreamEngineDeps): (req: IncomingMessage, res: ServerResponse) => void;
/**
 * Register the settings policy, the agent tool and the Web routes.
 * Every route relies on the WebServer's default `required` admission, so the
 * connection trust fence and credential check run before the handler.
 */
/**
 * Remove the WAV files `ru-tts-say` wrote for an archived session.
 */
export declare function cleanupArchivedSessionAudio(ctx: Context, sessionId: string, log?: {
    write(message: string): void;
}): Promise<void>;
/**
 * Register the settings policy, the agent tool and the Web routes.
 */
export declare function apply(ctx: Context, config: Config): void;
