/**
 * One status mirror shared by the card and every speak entry. A failed read
 * marks the engine unknown; it never claims a cold engine is unusable, and a
 * successful synthesis forces a fresh read because that is what loads it.
 * @module dsh-ru-tts/client/status
 */
import { type SnapshotStore } from '@deepseek-ai/dsh-client-store';
import type { TtsStatusView } from '../settings.ts';
/** The shared status snapshot. */
export declare function ttsStatusStore(): SnapshotStore<TtsStatusView>;
/** Ensure one read is under way; concurrent callers share the result. */
export declare function ensureTtsStatus(): Promise<void>;
/** Force a fresh read, even when another read is still in flight. */
export declare function refreshTtsStatus(): Promise<void>;
