/**
 * Host-side engine layer: settings → sidecar requests → stable error codes.
 *
 * The engine itself lives in the sidecar. This module resolves paths and
 * budgets, prepares the text, picks the voice and maps failures onto the
 * vocabulary the Web routes publish.
 * @module dsh-ru-tts/tts
 */
import type { DictionaryEntry } from './dictionary.ts';
import type { SpeechBudget, SpeechTextFormat, TtsEngine, TtsErrorCode, TtsSettings, TtsStatusView } from './settings.ts';
import type { CodeBlockMode, TableMode } from './normalize.ts';
import type { ModelVoiceMap } from './model-voice-map.ts';
import type { TakeTimings, WordTiming } from './word-timings.ts';
import { type DescribeResult, type ServiceClient } from './service.ts';
/** Engine identity of the default engine, used while the sidecar is cold. */
export declare const ENGINE_NAME: string;
/** A failure with a stable code the browser can map to copy. */
export declare class TtsError extends Error {
    readonly code: TtsErrorCode;
    readonly cause?: unknown | undefined;
    constructor(code: TtsErrorCode, message: string, cause?: unknown | undefined);
}
/** A fully resolved engine configuration. */
export interface TtsEngineConfig {
    /** Selected engine; the sidecar starts with this choice. */
    engine: TtsEngine;
    servicePath: string;
    bundlePath: string;
    onnxRuntimePath: string;
    voice: string;
    maxChars: number;
    timeoutMs: number;
    codeBlockMode: CodeBlockMode;
    englishReading: string;
    tableMode: TableMode;
    /** Per-model speech settings, with the `default` fallback entry. */
    modelVoiceMap?: ModelVoiceMap | undefined;
    /** User pronunciation overrides parsed from the settings JSON. */
    dictionary?: DictionaryEntry[] | undefined;
}
/** One synthesis request as accepted by the routes and the tool. */
export interface TtsSynthesis {
    text: string;
    voice?: string | undefined;
    /** LLM model id that produced the answer; selects its map entry. */
    model?: string | undefined;
    /** Markup form of `text`; `markdown` when omitted. */
    format?: SpeechTextFormat | undefined;
    /** Character budget `text` is clamped to; `reply` when omitted. */
    budget?: SpeechBudget | undefined;
}
/**
 * Read one synthesis request from a route body. Every route accepts the same
 * fields, so this is the only place their names and their validation live.
 * @param body - parsed JSON body of the request.
 * @returns the request the engine layer consumes.
 */
export declare function readSynthesisRequest(body: {
    readonly [key: string]: unknown;
}): TtsSynthesis;
/** Injection seam for tests; production uses the shared sidecar client. */
export interface TtsEngineDeps {
    client?: EngineClient | undefined;
}
/** The minimal client surface the engine layer uses. */
export type EngineClient = Pick<ServiceClient, 'describe' | 'warmup' | 'synthesize'>;
/** Client surface needed to forward PCM frames while the engine works. */
export type StreamingEngineClient = EngineClient & Pick<ServiceClient, 'synthesizeStream'>;
/** Injection seam for a streamed synthesis. */
export interface StreamEngineDeps extends TtsEngineDeps {
    client?: StreamingEngineClient | undefined;
    signal?: AbortSignal | undefined;
    /**
     * Receives cumulative word timings as each chunk finishes. Partial updates
     * carry `complete: false`; the final call carries `complete: true`.
     */
    onTimings?: ((timings: TakeTimings) => void) | undefined;
}
/** One completed streamed synthesis. */
export interface StreamedSpeech {
    voice: string;
    durationSec: number;
    /** Exact text the sidecar synthesized, after markdown stripping and clamp. */
    text: string;
    /** Word timings of the same audio; empty when the engine reported none. */
    words: WordTiming[];
}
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
 * Read the engine's identity and ffmpeg path without loading the model.
 * @param config - resolved engine settings.
 * @param deps - optional client override.
 * @returns the raw service description.
 */
export declare function engineDescription(config: TtsEngineConfig, deps?: TtsEngineDeps): Promise<DescribeResult>;
/**
 * Read the engine's identity and readiness. This never loads the model: a

 * Synthesize one text into a complete WAV.
 *
 * Markdown is stripped and the result is clamped to the configured budget: a
 * long answer speaks its opening rather than being refused. Blank speech is
 * refused before the sidecar is contacted.
 */
export declare function synthesizeSpeech(config: TtsEngineConfig, request: TtsSynthesis, deps?: TtsEngineDeps): Promise<Uint8Array>;
/**
 * Read the engine's output sample rate before a stream writes its headers.
 * This is a `describe` call: it never loads the model.
 */
export declare function engineSampleRate(config: TtsEngineConfig, deps?: TtsEngineDeps): Promise<number>;
/**
 * Synthesize one text, handing every PCM16 frame to `consume` while the
 * engine is still producing it. Markdown stripping, clamping and voice
 * selection are shared with the WAV path, so both speak the same words.
 */
export declare function synthesizeSpeechStream(config: TtsEngineConfig, request: TtsSynthesis, consume: (chunk: Uint8Array) => void, deps?: StreamEngineDeps): Promise<StreamedSpeech>;
/** HTTP status of one published error code. */
export declare function statusFor(code: TtsErrorCode): number;
