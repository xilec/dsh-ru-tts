/**
 * MediaSource-backed player for one Opus/WebM speech take.
 *
 * The Host sends one growing WebM file. The browser appends its chunks to a
 * `SourceBuffer`, so the native media element decodes Opus and its
 * `playbackRate` time-stretches without changing the voice pitch. The same
 * element remains seekable after the response ends and its duration is final.
 * @module dsh-ru-tts/client/speech-player
 */
import type { TtsErrorCode } from '../settings.ts';
import type { TtsSynthesizeRequest } from '../settings.ts';
import type { TakeTimings } from '../word-timings.ts';
/** Media type the Host's encoder produces. */
export declare const OPUS_MIME = "audio/webm; codecs=opus";
/** Lifecycle of one take. */
export type SpeechPlayerStatus = 'loading' | 'playing' | 'paused' | 'ended' | 'error';
/** Immutable view of one player, suitable for React. */
export interface SpeechPlayerState {
    status: SpeechPlayerStatus;
    playing: boolean;
    ended: boolean;
    currentTime: number;
    /** Expected total while live, final media duration afterwards. */
    duration: number;
    /** Audio received by the browser, including the part already played. */
    buffered: number;
    buffering: boolean;
    error: string | null;
    errorCode: TtsErrorCode | 'generic' | null;
}
/** Options for one player. */
export interface SpeechPlayerOptions {
    onChange: (state: SpeechPlayerState) => void;
    rate?: number | undefined;
    volume?: number | undefined;
    muted?: boolean | undefined;
    /** Test seams; production uses the browser's media stack. */
    createAudio?: (() => HTMLAudioElement) | undefined;
    createMediaSource?: (() => MediaSource) | undefined;
    /** Test seam: load the take's word timings; omitted disables highlighting. */
    loadTimings?: ((request: TtsSynthesizeRequest, onTimings?: (timings: TakeTimings) => void) => Promise<TakeTimings | null>) | undefined;
    /** Called for every timings update, and once with null when there are none. */
    onTimings?: ((timings: TakeTimings | null) => void) | undefined;
}
/**
 * Clamp a seek request to audio that exists.
 * @param requested - target in seconds.
 * @param buffered - buffered end while the take is live.
 * @param duration - final duration after the stream ends, or null while live.
 * @returns a target inside the playable audio.
 */
export declare function clampSeek(requested: number, buffered: number, duration: number | null): number;
/** Rough length used only while the track is still growing. */
export declare function estimateSpeechDuration(text: string): number;
/** One MSE-backed take; the session owns at most a handful of these. */
export declare class SpeechPlayer {
    private readonly audio;
    private readonly options;
    private readonly abort;
    private objectUrl;
    private mediaSource;
    private sourceBuffer;
    private buffered;
    private expected;
    private finalDuration;
    private status;
    private rate;
    private error;
    private errorCode;
    private playIntent;
    private started;
    private complete;
    private closed;
    /** @param options - state sink, initial preferences and test factories. */
    constructor(options: SpeechPlayerOptions);
    /** @returns the current immutable view. */
    snapshot(): SpeechPlayerState;
    /** @returns whether the response ended and the element has a final duration. */
    get finished(): boolean;
    /**
     * Synthesize one answer and append the encoded bytes as they arrive.
     * @param request - text and optional voice override.
     * @returns when the stream and playback have been set up, not when it ends.
     */
    start(request: TtsSynthesizeRequest): Promise<void>;
    /**
     * Play a finished WAV when the browser cannot use a media source at all.
     * @param blob - complete audio from the one-shot route.
     */
    playBlob(blob: Blob): Promise<void>;
    /** Pause without dropping the buffered audio. */
    pause(): void;
    /** Resume from the current position; a finished take restarts. */
    resume(): void;
    /** Toggle play and pause. */
    toggle(): void;
    /** @param seconds - absolute target, clamped to received audio. */
    seek(seconds: number): void;
    /** @param rate - new pitch-preserving playback rate. */
    setRate(rate: number): void;
    /** Re-apply the requested rate after the element loads a new source. */
    private applyRate;
    /** @param volume - new output gain in [0, 1]. */
    setVolume(volume: number): void;
    /** @param muted - whether output is muted. */
    setMuted(muted: boolean): void;
    /** @returns the media position in seconds; the highlight's only clock. */
    position(): number;
    /** Load the take's timings without ever failing the playback it belongs to. */
    private fetchTimings;
    /** Cancel the request, stop audio and release all object URLs. */
    close(): void;
    /** Attach an empty media source and wait for its source buffer. */
    private openSourceBuffer;
    /** Append one chunk and wait for the source buffer to accept the next. */
    private append;
    /** Mark the stream complete so playback becomes fully seekable. */
    private finishStream;
    /** Play only once the buffer actually holds media data. */
    private maybePlay;
    private playElement;
    /** @returns the end of the last buffered range, or the last known extent. */
    private bufferedNow;
    private refresh;
    private fail;
}
