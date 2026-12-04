/**
 * ffmpeg-backed Opus/WebM encoder for progressive speech playback.
 *
 * The sidecar produces raw PCM16 frames. This module owns one encoder process
 * per take: its stdin accepts the samples, its stdout is the growing WebM file
 * the browser appends to a media source. The muxer writes its header before
 * the first audio frame, so a response can start without buffering a take.
 * @module dsh-ru-tts/opus-stream
 */
import { type ChildProcessWithoutNullStreams } from 'node:child_process';
/** Exact media type the browser's media source needs. */
export declare const OPUS_CONTENT_TYPE = "audio/webm; codecs=opus";
/**
 * Build the ffmpeg arguments for one PCM16 input stream.
 * @param sampleRate - input sample rate from the service description.
 * @returns the argument vector, excluding the binary path.
 */
export declare function opusEncoderArgs(sampleRate: number): string[];
/** The encoder surface the route uses; tests can inject a double. */
export interface OpusEncoderLike {
    readonly stdout: NodeJS.ReadableStream;
    write(chunk: Uint8Array): boolean;
    end(): void;
    kill(): void;
    readonly diagnostics: string;
    waitForExit(): Promise<number>;
}
/** One supervised ffmpeg process. */
export declare class OpusEncoder implements OpusEncoderLike {
    readonly child: ChildProcessWithoutNullStreams;
    private readonly exited;
    private stderrTail;
    private lastError;
    /**
     * Start the encoder. The caller must consume stdout.
     * @param binary - absolute ffmpeg path reported by the service.
     * @param sampleRate - input PCM sample rate.
     */
    constructor(binary: string, sampleRate: number);
    /** @returns the encoder's stdout stream. */
    get stdout(): NodeJS.ReadableStream;
    /** Write one PCM frame. */
    write(chunk: Uint8Array): boolean;
    /** Signal the end of PCM input so ffmpeg can flush the tail. */
    end(): void;
    /** Stop the process; safe after a normal exit. */
    kill(): void;
    /** @returns spawn or pipe diagnostics, or an empty string. */
    get diagnostics(): string;
    /** @returns the process exit code, or -1 when it was killed by a signal. */
    waitForExit(): Promise<number>;
}
