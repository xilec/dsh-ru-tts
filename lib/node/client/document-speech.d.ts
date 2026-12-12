/**
 * One document take: the file being read, its spoken text and one player.
 *
 * The corner control and the player card read the same external store, so the
 * audio survives a preview re-render, a tab switch or an unmounted control.
 * A take claims the page's playback slot, which pauses an assistant take and is
 * paused by one, and the player card closes it when the page is left.
 * @module dsh-ru-tts/client/document-speech
 */
import type { SpeechTextFormat, TtsErrorCode } from '../settings.ts';
import type { DocumentText, WorkspaceFilesFace } from './document-text.ts';
import { SpeechPlayer } from './speech-player.ts';
import type { SpeechPlayerOptions, SpeechPlayerState } from './speech-player.ts';
/** The document a take belongs to. */
export interface DocumentIdentity {
    readonly sessionId: string;
    /** The path as the starting surface knew it; absolute from the preview. */
    readonly path: string;
    readonly title: string;
}
/** Why a take carries no audio. */
export interface DocumentFailure {
    readonly code: TtsErrorCode | 'generic' | 'empty' | 'unreadable';
    readonly message: string;
}
/** Everything the corner control and the player card render. */
export interface DocumentSpeechState {
    readonly document: DocumentIdentity | null;
    /** The text sent to the engine; null while it is still being read. */
    readonly text: string | null;
    /** How the text is declared to the engine. */
    readonly format: SpeechTextFormat;
    /** Whether the take speaks a selection instead of the whole file. */
    readonly selection: boolean;
    /** Whether the file was longer than the document budget. */
    readonly truncated: boolean;
    /** Whether the document text is still being read. */
    readonly preparing: boolean;
    readonly player: SpeechPlayerState | null;
    /** Rate the current and the next player run at. */
    readonly rate: number;
    readonly volume: number;
    readonly muted: boolean;
    /** Remembered voice; null asks the engine for its own default. */
    readonly voice: string | null;
    readonly failure: DocumentFailure | null;
}
/** What one take is started from. */
export interface StartDocumentRequest {
    readonly sessionId: string;
    readonly path: string;
    /** Title override; the file name when omitted. */
    readonly title?: string | undefined;
    /** Selected text to speak instead of the file. */
    readonly selection?: string | null | undefined;
}
/**
 * Whether a take is still producing audio.
 *
 * A stopped take keeps the card and its document as the surface it stopped on,
 * so naming a document is not the same as reading it.
 * @param state - the document take.
 * @returns whether the card is preparing, loading or playing.
 */
export declare function documentTakeRunning(state: DocumentSpeechState): boolean;
/** Reads one document's whole text; production wires the workspace face. */
export type DocumentTextReader = (sessionId: string, path: string, signal: AbortSignal) => Promise<DocumentText>;
/**
 * Read one document through a files face, or reject when the face is absent.
 * @param files - the Session's workspace files face, or undefined on a runtime without it.
 * @returns the document's text.
 */
export declare function workspaceReader(files: WorkspaceFilesFace | undefined): DocumentTextReader;
/** The one document store used by the browser half. */
export declare class DocumentSpeechStore {
    private readonly createPlayer;
    private readonly voicePreference;
    private state;
    private readonly listeners;
    private player;
    private claim;
    private controller;
    private generation;
    private readText;
    /**
     * @param createPlayer - player factory, replaceable in tests.
     * @param readText - whole-file reader, replaceable in tests and mounted late.
     * @param voicePreference - remembered voice access, replaceable in tests.
     */
    constructor(createPlayer?: (options: SpeechPlayerOptions) => SpeechPlayer, readText?: DocumentTextReader, voicePreference?: {
        readonly read: () => string | null;
        readonly write: (voice: string | null) => void;
    });
    /**
     * Replace the whole-file reader once the Session's workspace face is mounted.
     * @param read - the reader every later take uses.
     */
    useReader(read: DocumentTextReader): void;
    /** React external-store subscription. */
    subscribe: (listener: () => void) => (() => void);
    /** React external-store snapshot. */
    getState: () => DocumentSpeechState;
    /** @returns true while one document owns the take. */
    isActive(sessionId: string, path: string): boolean;
    /**
     * Start a take for one document, replacing any other take.
     *
     * The text is a selection when the caller captured one, otherwise the whole
     * file read through the workspace face.
     * @param request - the document and its optional selection.
     */
    start(request: StartDocumentRequest): Promise<void>;
    /** Stop the audio, keeping the document and its text ready for replay. */
    stop(): void;
    /** Stop the audio and forget the document. */
    close(): void;
    /** Play the current document, restarting it after a stop or a failure. */
    play(): void;
    /** Pause the current take. */
    pause(): void;
    /** Toggle play and pause. */
    toggle(): void;
    /** @param seconds - target inside the received audio. */
    seek(seconds: number): void;
    /** @param rate - shared playback speed the next player starts at. */
    setRate(rate: number): void;
    /** @param volume - shared gain the next player starts at. */
    setVolume(volume: number): void;
    /** @param muted - whether document audio is muted. */
    setMuted(muted: boolean): void;
    /** Toggle mute without changing the volume. */
    toggleMuted(): void;
    /**
     * Remember a voice and restart the current text with it.
     *
     * One request synthesizes one text, so there is no cheap position to resume
     * from: the take restarts from the beginning of the same spoken text.
     * @param voice - voice id, or null for the engine's default.
     */
    setVoice(voice: string | null): void;
    /** Create one player for the current text and start it. */
    private playText;
    /** Claim the page's playback slot for the current player. */
    private claimSlot;
    /** Close the player and release its playback slot. */
    private stopPlayer;
    /** @param player - the player that reported. @param next - its new snapshot. */
    private onPlayerChange;
    private emit;
}
/** The one document take of the page. */
export declare const documentSpeech: DocumentSpeechStore;
