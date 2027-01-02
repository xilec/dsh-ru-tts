/**
 * Browser → Host route calls. The page sends text and receives WAV bytes;
 * stable failure codes arrive as JSON on non-2xx answers.
 * @module dsh-ru-tts/client/api
 */
import type { CacheStats, TtsErrorCode, TtsStatusView, TtsSynthesizeRequest } from '../settings.ts';
import type { TakeTimings } from '../word-timings.ts';
/** A route failure carrying the Host's stable code. */
export declare class TtsClientError extends Error {
    readonly code: TtsErrorCode | 'generic';
    constructor(code: TtsErrorCode | 'generic', message: string);
}
/** Read the engine status mirror without loading the model. */
export declare function fetchTtsStatus(): Promise<TtsStatusView>;
/** Delete every derived cache file in the active profile. */
export declare function clearAudioCache(): Promise<CacheStats>;
/** Synthesize one text into a WAV blob. */
export declare function requestSpeech(request: TtsSynthesizeRequest): Promise<Blob>;
/**
 * One open streaming synthesis returned by the Host.
 */
export interface SpeechStream {
    /** Output rate from the response headers. */
    sampleRate: number;
    /** Raw PCM16 chunks in arrival order. */
    chunks: ReadableStream<Uint8Array>;
}
/**
 * Open the progressive route. The promise resolves on the response headers,
 * before the synthesis is complete; a failure before the first frame is a
 * normal coded error, just like the WAV route.
 */
export declare function openSpeechStream(request: TtsSynthesizeRequest, options?: {
    signal?: AbortSignal | undefined;
}): Promise<SpeechStream>;
/** One open Opus/WebM response for the media-source player. */
export interface OpusSpeechStream {
    chunks: ReadableStream<Uint8Array>;
}
/**
 * Open the encoded route. Headers arrive before the synthesis completes, so
 * the first WebM bytes can be appended while the engine keeps working.
 * @param request - text and optional voice override.
 * @param options - abort signal for a replaced or closed take.
 * @returns the response body as a byte stream.
 */
export declare function openOpusSpeech(request: TtsSynthesizeRequest, options?: {
    signal?: AbortSignal | undefined;
}): Promise<OpusSpeechStream>;
/**
 * Fetch the word timings of the take a request names.
 *
 * The Host answers newline-delimited JSON: partial updates while the take is
 * still synthesizing and a final line with `complete: true`. Each parsed line
 * reaches `onTimings` as it arrives; the last arrived timings are returned.
 * @param request - the same text, voice and model sent to the encoded route.
 * @param onTimings - receives every update in order as it arrives.
 * @returns the timings, or null when the Host has none for that take.
 */
export declare function requestWordTimings(request: TtsSynthesizeRequest, onTimings?: (timings: TakeTimings) => void): Promise<TakeTimings | null>;
/** Phase a running bundle download is in. */
export type BundlePhase = 'manifest' | 'download' | 'verify' | 'install';
/** Component one download task installs. */
export type BundleComponent = 'teratts' | 'gigaedge' | 'accent';
/** The accent component already on disk, as the status route probes it. */
export interface BundleAccentView {
    present: boolean;
    valid: boolean;
    path: string;
    variant?: string;
}
/** The bundle already on disk, as the status route probes it. */
export interface BundleInstalledView {
    present: boolean;
    valid: boolean;
    path: string;
    bundleVersion?: string;
    voices?: string[];
}
/** Snapshot of the bundle downloader. */
export interface BundleSnapshotView {
    state: 'idle' | 'running' | 'failed';
    component?: BundleComponent;
    variant?: string;
    phase?: BundlePhase;
    fileIndex?: number;
    fileCount?: number;
    currentFile?: string;
    bytesDone?: number;
    bytesTotal?: number;
    bytesPerSecond?: number;
    installed: BundleInstalledView;
    accent: BundleAccentView;
    error?: {
        code: string;
        message: string;
    };
    /** The requested configuration was already installed; nothing ran. */
    alreadyInstalled?: boolean;
}
/** A bundle route failure carrying the Host's stable code. */
export declare class BundleClientError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
/** Read the bundle downloader snapshot. */
export declare function fetchBundleStatus(): Promise<BundleSnapshotView>;
/**
 * Start a bundle download with the saved settings.
 * @param component - component to install; the TeraTTSv2 bundle by default when omitted.
 * @param variant - accent variant id, for an accent task.
 */
export declare function startBundleDownload(component?: BundleComponent, variant?: string | undefined): Promise<BundleSnapshotView>;
/** Cancel the running bundle download. */
export declare function cancelBundleDownload(): Promise<void>;
