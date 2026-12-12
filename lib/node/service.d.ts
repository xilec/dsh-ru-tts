/**
 * Sidecar client. One long-lived process per configuration serves every
 * synthesis in a Host profile, so the model is loaded once.
 *
 * The protocol is newline-delimited JSON on stdio. Requests carry ids, audio
 * frames arrive before a terminal `done`, and diagnostics stay on stderr.
 * @module dsh-ru-tts/service
 */
import type { DictionaryEntry } from './dictionary.ts';
import type { TtsEngine, TtsErrorCode, TtsVoice } from './settings.ts';
import type { WordTiming } from './word-timings.ts';
/** Failure codes the client can report. */
export type ServiceErrorCode = TtsErrorCode | 'shutting-down';
/** A failure carrying a stable code. */
export declare class ServiceError extends Error {
    readonly code: ServiceErrorCode;
    readonly cause?: unknown | undefined;
    constructor(code: ServiceErrorCode, message: string, cause?: unknown | undefined);
}
/** One audio frame of a synthesis answer. */
export interface AudioFrame {
    seq: number;
    format: 'wav' | 'pcm';
    data: Uint8Array;
}
/** One synthesis call and its optional reading preferences. */
export interface SynthesisRequest {
    text: string;
    voice: string;
    codeBlockMode?: string | undefined;
    englishReading?: string | undefined;
    /** User pronunciation overrides; omitted keeps the built-in readings. */
    dictionary?: DictionaryEntry[] | undefined;
}
/** Map the client's camelCase options onto the wire's snake_case fields. */
export declare function wireRequest(request: SynthesisRequest): Record<string, unknown>;
/** Result of `describe` and `warmup`, narrowed from the wire. */
export interface DescribeResult {
    protocolVersion: number;
    serviceVersion: string;
    engine: string;
    ready: boolean;
    sampleRate: number;
    voices: TtsVoice[];
    detail: string | null;
    /** Absolute ffmpeg path reported by the service, or null when unavailable. */
    ffmpegPath: string | null;
}
/** One completed non-streaming synthesis. */
export interface SynthesisResult {
    wav: Uint8Array;
    durationSec: number;
}
/** Options for spawning and supervising the sidecar. */
export interface ServiceClientOptions {
    binary: string;
    bundleDir: string;
    /** Engine selection passed to the sidecar as `--engine`. */
    engine?: TtsEngine | undefined;
    binaryArgs?: string[] | undefined;
    env?: Record<string, string> | undefined;
    onnxRuntimePath?: string | undefined;
    timeoutMs?: number | undefined;
    log?: ((message: string) => void) | undefined;
}
/** Protocol revision this client understands. */
export declare const PROTOCOL_VERSION = 1;
/**
 * Narrow a wire payload onto the client's `DescribeResult`.
 * A foreign protocol revision is refused before any engine call.
 */
export declare function toDescribeResult(value: unknown): DescribeResult;
/** Decode one `audio` frame; unknown containers are ignored. */
export declare function decodeFrame(message: Record<string, unknown>): AudioFrame | null;
/** One supervised sidecar process. */
export declare class ServiceClient {
    private readonly options;
    private child;
    private reader;
    private handshake;
    private readonly pending;
    private nextId;
    constructor(options: ServiceClientOptions);
    /** Read engine identity and voices without loading the model. */
    describe(): Promise<DescribeResult>;
    /** Load the bundle; the answer has the same shape as `describe`. */
    warmup(): Promise<DescribeResult>;
    /** Synthesize one text into a complete WAV. */
    synthesize(request: SynthesisRequest): Promise<SynthesisResult>;
    /**
     * Synthesize one text, handing every PCM frame to `consume` as it arrives.
     * An abort cancels the running sidecar job instead of queueing a cancel
     * request behind it, and rejects the pending stream with `cancelled`.
     */
    synthesizeStream(request: SynthesisRequest, consume: (chunk: Uint8Array) => void, signal?: AbortSignal): Promise<{
        durationSec: number;
        words: WordTiming[];
    }>;
    /** Signal a running synthesis to stop without waiting for its answer. */
    cancelSynthesis(target: string): boolean;
    /** Ask the service to flush queued work and exit. */
    shutdown(): Promise<void>;
    /** Stop the process and fail every pending request. */
    dispose(): void;
    private request;
    /** Verify the protocol revision once per process. */
    private ensureHandshake;
    /** Write a cancel request without tracking a response. */
    private sendCancel;
    private ensure;
    /** Drop the process and fail everything waiting on it. */
    private break;
    private handleLine;
    private settle;
    private fail;
    private failAll;
}
/** Package root, three levels above this module in `lib/node/`. */
export declare function packageRoot(): string;
/** The sidecar executable name on `platform` (`process.platform` by default). */
export declare function serviceBinaryName(platform?: NodeJS.Platform): string;
/**
 * Resolve the sidecar binary: explicit setting, then environment, then the
 * binary shipped with the installed package, then the workspace build. An
 * explicit path is never silently substituted. The `root` parameter lets
 * tests exercise the packaged-binary branch without a real install, and
 * `platform` lets them check the Windows executable name.
 */
export declare function resolveServicePath(configured: string, root?: string, platform?: NodeJS.Platform): string;
/** Resolve the bundle: explicit setting, environment, then the selected engine's data dir. */
export declare function resolveBundlePath(configured: string, engine?: TtsEngine): string;
/** Get the process-wide client, replacing it when the configuration changes. */
export declare function getServiceClient(options: ServiceClientOptions): ServiceClient;
/** Stop the shared client; called when the Host plugin is disposed. */
export declare function stopServiceClient(): Promise<void>;
