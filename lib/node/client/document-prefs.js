/**
 * Browser-local document voice: one preference shared by every document take.
 *
 * The voice is a matter of taste per document rather than a Session setting, so
 * it lives beside the playback preferences in `localStorage`; a blocked storage
 * only removes persistence, not the control.
 * @module dsh-ru-tts/client/document-prefs
 */
/** Storage key of the remembered document voice. */
const VOICE_KEY = 'ru-tts.document.voice';
/** @returns the remembered voice id, or null for the engine's own default. */
export function readDocumentVoice() {
    try {
        const raw = localStorage.getItem(VOICE_KEY);
        return raw === null || raw.trim() === '' ? null : raw;
    }
    catch {
        return null;
    }
}
/** @param voice - voice id to remember, or null to forget it. */
export function writeDocumentVoice(voice) {
    try {
        if (voice === null)
            localStorage.removeItem(VOICE_KEY);
        else
            localStorage.setItem(VOICE_KEY, voice);
    }
    catch {
        // Private mode: the choice still applies to this take.
    }
}
//# sourceMappingURL=document-prefs.js.map