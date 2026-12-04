/**
 * The single speech player shared by every speak action.
 *
 * A long answer starts as soon as its first PCM frame arrives; a new take
 * cancels the previous request and closes its audio context. The session owns
 * the reducer state so React can subscribe to one stable snapshot instead of
 * each message keeping a private player that might keep sounding after its
 * row is unmounted.
 * @module dsh-ru-tts/client/player-session
 */
import type { TtsSynthesizeRequest } from '../settings.ts';
import { type PlayerState } from './player-state.ts';
/** WAV route used when the browser cannot read a streaming response. */
export type SpeechFallback = (request: TtsSynthesizeRequest) => Promise<Blob>;
/** What starting one take needs. */
export interface PlaySpeechOptions {
    takeId: string;
    request: TtsSynthesizeRequest;
    fallback: SpeechFallback;
}
/** @returns the snapshot React renders; identity is stable between changes. */
export declare function playerSnapshot(): PlayerState;
/** Subscribe to player changes. */
export declare function subscribePlayer(listener: () => void): () => void;
/** Stop playback for good, for example when the owning row unmounts. */
export declare function stopSpeech(): void;
/** Toggle the active take; events from another message are ignored. */
export declare function toggleSpeech(takeId: string): void;
/**
 * Start one take, cancelling whatever was playing.
 *
 * Failures are published as state, never thrown to the click handler. A
 * transport-level failure before any audio also retries through the one-shot
 * WAV route, which is how a browser without stream bodies keeps working.
 */
export declare function playSpeech(options: PlaySpeechOptions): Promise<void>;
