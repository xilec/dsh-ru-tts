/**
 * Progressive playback of a streamed synthesis.
 *
 * The Host forwards raw 16-bit mono PCM while the engine is still working.
 * This player turns that byte stream into ~200 ms WebAudio blocks and puts
 * each block exactly after the previous one on the audio timeline, so the
 * first bytes can be heard without waiting for the end of the synthesis.
 *
 * The class holds no React state: the session publishes its own snapshots and
 * keeps this object as the only owner of an audio context.
 * @module dsh-ru-tts/client/stream-player
 */
/** Target duration of one scheduled block, in milliseconds. */
export declare const FRAME_MS = 200;
/** The WebAudio surface the player needs; `AudioContext` satisfies it. */
export interface AudioSink {
    readonly currentTime: number;
    readonly destination: AudioNode;
    createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
    createBufferSource(): AudioBufferSourceNode;
    resume(): Promise<void>;
    suspend(): Promise<void>;
    close(): Promise<void>;
}
/** Injection seam for tests; production creates a browser `AudioContext`. */
export type AudioSinkFactory = () => AudioSink;
/** @returns bytes in one full 200 ms block of PCM16 mono at `sampleRate`. */
export declare function frameBytesFor(sampleRate: number): number;
/**
 * Schedule one synthesis' PCM bytes on a gapless WebAudio timeline.
 */
export declare class StreamPlayer {
    #private;
    private readonly sampleRate;
    private readonly sinkFactory;
    /**
     * @param sampleRate - output rate from the stream headers.
     * @param sinkFactory - creates the audio context on the first frame.
     */
    constructor(sampleRate: number, sinkFactory?: AudioSinkFactory);
    /** @returns full blocks scheduled so far. */
    get blocks(): number;
    /** @returns bytes held for the next block. */
    get pendingBytes(): number;
    /** @returns seconds played from the beginning of this take. */
    get playedSec(): number;
    /**
     * Append transport bytes and schedule every complete block they make.
     * The first bytes are played immediately, even when a frame is shorter
     * than 200 ms; later blocks always have the target duration.
     * @returns the number of blocks scheduled by this call.
     */
    push(bytes: Uint8Array): number;
    /**
     * Mark the byte stream complete, playing a short tail if one remains.
     * @returns the number of blocks scheduled by this call.
     */
    finish(): number;
    /** Freeze the timeline; already scheduled blocks wait for a resume. */
    pause(): void;
    /** Continue a paused timeline from the same position. */
    resume(): void;
    /** Resolve once every scheduled block has ended. */
    drained(): Promise<void>;
    /** Stop all audio and release the context. */
    close(): void;
}
