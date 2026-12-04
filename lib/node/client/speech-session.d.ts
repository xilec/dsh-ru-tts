/**
 * Session-level playback state: one queue of finalized answers and one active
 * take. The dock and every speak entry read the same external store, so audio
 * survives a message row being folded, virtualized or unmounted.
 * @module dsh-ru-tts/client/speech-session
 */
import type { TtsErrorCode } from '../settings.ts';
import type { TtsSynthesizeRequest } from '../settings.ts';
import { SpeechPlayer } from './speech-player.ts';
import type { SpeechPlayerOptions, SpeechPlayerState } from './speech-player.ts';
/** One speakable assistant answer in transcript order. */
export interface SpeechEntry {
    messageId: string;
    text: string;
    excerpt: string;
    /** LLM model that produced the answer; selects its voice-map entry Host-side. */
    model?: string | undefined;
}
/** Everything the dock renders. */
export interface SpeechSessionState {
    entries: SpeechEntry[];
    activeId: string | null;
    /** The dock occupies a pinned slot above the composer while a take exists. */
    pinned: boolean;
    player: SpeechPlayerState | null;
    muted: boolean;
    rate: number;
    volume: number;
    failure: {
        code: TtsErrorCode | 'generic' | 'empty';
        message: string;
    } | null;
}
/** @returns a short first-words excerpt for the dock's identity row. */
export declare function excerptOf(text: string): string;
/** The one session store used by the browser half. */
export declare class SpeechSessionStore {
    private readonly createPlayer;
    private readonly fallback;
    private state;
    private readonly listeners;
    private readonly players;
    private readonly claims;
    private readonly autoAdvanced;
    private readonly fallbackUsed;
    private sessionId;
    /**
     * @param createPlayer - player factory, replaceable in tests.
     * @param fallback - one-shot WAV synthesis for browsers without media source.
     */
    constructor(createPlayer?: (options: SpeechPlayerOptions) => SpeechPlayer, fallback?: (request: TtsSynthesizeRequest) => Promise<Blob>);
    /** React external-store subscription. */
    subscribe: (listener: () => void) => (() => void);
    /** React external-store snapshot; identity changes only with state. */
    getState: () => SpeechSessionState;
    /** @param id - session whose queue the dock should show. */
    syncSession(id: string): void;
    /** @param entries - finalized answers in transcript order. */
    setEntries(entries: SpeechEntry[]): void;
    /**
     * Play one answer, synthesizing it when no take exists yet.
     * @param messageId - durable assistant message id.
     * @param text - fallback words when the answer is outside the loaded window.
     */
    play(messageId: string, text?: string, options?: {
        pin?: boolean;
        model?: string;
    }): void;
    /** Pause the active take. */
    pause(): void;
    /** Resume the active take, restarting it after a natural end. */
    resume(): void;
    /** Toggle play and pause. */
    toggle(): void;
    /** @param seconds - target inside the received audio. */
    seek(seconds: number): void;
    /** Play the following answer, synthesizing it if needed. */
    next(): void;
    /** Play the preceding answer, synthesizing it if needed. */
    previous(): void;
    /** @param muted - whether session audio is muted. */
    setMuted(muted: boolean): void;
    /** Toggle mute without changing the volume slider's value. */
    toggleMuted(): void;
    /** @param rate - rate applied to every cached take. */
    setRate(rate: number): void;
    /** @param volume - gain applied to every cached take. */
    setVolume(volume: number): void;
    /** @returns the answer currently identified by the dock. */
    activeEntry(): SpeechEntry | null;
    /** Stop all audio, release every claim and leave the dock empty. */
    closeAll(): void;
    private advance;
    private applyPrefs;
    private onPlayer;
    private publish;
    private publishFailure;
    private activePlayer;
    private disposePlayer;
    private trimPlayers;
    private emit;
}
/** One store for the browser half, shared by the speak entries and the dock. */
export declare const speechSession: SpeechSessionStore;
