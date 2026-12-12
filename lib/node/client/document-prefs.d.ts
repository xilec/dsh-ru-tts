/**
 * Browser-local document voice: one preference shared by every document take.
 *
 * The voice is a matter of taste per document rather than a Session setting, so
 * it lives beside the playback preferences in `localStorage`; a blocked storage
 * only removes persistence, not the control.
 * @module dsh-ru-tts/client/document-prefs
 */
/** @returns the remembered voice id, or null for the engine's own default. */
export declare function readDocumentVoice(): string | null;
/** @param voice - voice id to remember, or null to forget it. */
export declare function writeDocumentVoice(voice: string | null): void;
