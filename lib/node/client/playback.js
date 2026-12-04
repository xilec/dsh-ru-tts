/**
 * One playback slot for the page. The dock, the audition and any other audio
 * surface claim it before advancing, so two takes never sound at once.
 * @module dsh-ru-tts/client/playback
 */
/** Pause callback of the player that currently owns the slot. */
let active = null;
/**
 * Take the slot, pausing whoever held it.
 * @param pause - pauses the claiming player.
 */
export function claimPlayback(pause) {
    const previous = active;
    active = pause;
    if (previous !== null && previous !== pause)
        previous();
}
/**
 * Release the slot if this player still owns it.
 * @param pause - the same callback used to claim.
 */
export function releasePlayback(pause) {
    if (active === pause)
        active = null;
}
//# sourceMappingURL=playback.js.map