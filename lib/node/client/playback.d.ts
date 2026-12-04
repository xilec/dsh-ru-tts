/**
 * One playback slot for the page. The dock, the audition and any other audio
 * surface claim it before advancing, so two takes never sound at once.
 * @module dsh-ru-tts/client/playback
 */
/**
 * Take the slot, pausing whoever held it.
 * @param pause - pauses the claiming player.
 */
export declare function claimPlayback(pause: () => void): void;
/**
 * Release the slot if this player still owns it.
 * @param pause - the same callback used to claim.
 */
export declare function releasePlayback(pause: () => void): void;
