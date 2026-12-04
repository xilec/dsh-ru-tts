/**
 * Host-side engine layer: settings → sidecar requests → stable error codes.
 *
 * The engine itself lives in the sidecar. This module resolves paths and
 * budgets, prepares the text, picks the voice and maps failures onto the
 * vocabulary the Web routes publish.
 * @module dsh-ru-tts/tts
 */
import type { TtsErrorCode, TtsSettings, TtsStatusView } from './settings.ts';
import { type ServiceClient } from './service.ts';
/** Engine identity used when the service has not reported one. */
export declare const ENGINE_NAME = "terattsv2-distilled";
/** A failure with a stable code the browser can map to copy. */
export declare class TtsError extends Error {
    readonly code: TtsErrorCode;
    readonly cause?: unknown | undefined;
    constructor(code: TtsErrorCode, message: string, cause?: unknown | undefined);
}
/** A fully resolved engine configuration. */
export interface TtsEngineConfig {
    servicePath: string;
    bundlePath: string;
    onnxRuntimePath: string;
    voice: string;
    maxChars: number;
    timeoutMs: number;
}
/** One synthesis request as accepted by the routes and the tool. */
export interface TtsSynthesis {
    text: string;
    voice?: string | undefined;
}
/** Injection seam for tests; production uses the shared sidecar client. */
export interface TtsEngineDeps {
    client?: EngineClient | undefined;
}
/** The minimal client surface the engine layer uses. */
export type EngineClient = Pick<ServiceClient, 'describe' | 'warmup' | 'synthesize'>;
/**
 * Resolve a settings section into a fully defaulted engine configuration.
 * Explicit paths win even when the file is absent; non-positive budgets fall
 * back to defaults.
 */
export declare function resolveEngineConfig(section: TtsSettings): TtsEngineConfig;
/**
 * Read the engine's identity and readiness. This never loads the model: a
 * cold sidecar answers `ready: false` and the first synthesis pays the load.
 * A sidecar that cannot start is reported as a 200 view with a detail string.
 */
export declare function engineStatus(config: TtsEngineConfig, deps?: TtsEngineDeps): Promise<TtsStatusView>;
/**
 * Synthesize one text into a complete WAV.
 *
 * Markdown is stripped and the result is clamped to the configured budget: a
 * long answer speaks its opening rather than being refused. Blank speech is
 * refused before the sidecar is contacted.
 */
export declare function synthesizeSpeech(config: TtsEngineConfig, request: TtsSynthesis, deps?: TtsEngineDeps): Promise<Uint8Array>;
/** HTTP status of one published error code. */
export declare function statusFor(code: TtsErrorCode): number;
