/**
 * Local TeraTTSv2 speech synthesis, Host half.
 *
 * The browser asks two questions: what the engine can do (`status`) and what
 * one text sounds like (`synthesize`). A third route reports and controls the
 * model-bundle download. The sidecar stays behind this plugin: the page never
 * spawns it and never sees its protocol.
 * @module dsh-ru-tts
 */
import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
/** Cordis plugin name (the profile entry id). */
export declare const name = "ru-tts";
/** Live, volatile settings projected into the configuration card. */
export interface Config {
    servicePath: Volatile<string | undefined>;
    bundlePath: Volatile<string | undefined>;
    onnxRuntimePath: Volatile<string | undefined>;
    voice: Volatile<string | undefined>;
    maxChars: Volatile<number>;
    timeoutMs: Volatile<number>;
    bundleUrl: Volatile<string | undefined>;
}
/** Schemastery schema: every field is volatile so the card can edit it live. */
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    servicePath: z<string, string, "volatile-defined">;
    bundlePath: z<string, string, "volatile-defined">;
    onnxRuntimePath: z<string, string, "volatile-defined">;
    voice: z<string, string, "volatile-defined">;
    maxChars: z<number, number, "volatile-defined">;
    timeoutMs: z<number, number, "volatile-defined">;
    bundleUrl: z<string, string, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    servicePath: z<string, string, "volatile-defined">;
    bundlePath: z<string, string, "volatile-defined">;
    onnxRuntimePath: z<string, string, "volatile-defined">;
    voice: z<string, string, "volatile-defined">;
    maxChars: z<number, number, "volatile-defined">;
    timeoutMs: z<number, number, "volatile-defined">;
    bundleUrl: z<string, string, "volatile-defined">;
}>>, "plain">;
/**
 * Register the settings policy, the agent tool and the Web routes.
 * Every route relies on the WebServer's default `required` admission, so the
 * connection trust fence and credential check run before the handler.
 */
export declare function apply(ctx: Context, config: Config): void;
