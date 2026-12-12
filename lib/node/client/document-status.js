/**
 * The status line of the document card, as one pure mapping.
 *
 * The card renders it, and a unit test tables it without a DOM, so the copy for
 * every player state stays checkable outside the browser suite.
 * @module dsh-ru-tts/client/document-status
 */
/**
 * @param state - the document take.
 * @returns the locale key naming what the card is doing.
 */
export function documentStatusKey(state) {
    if (state.preparing)
        return 'docPreparing';
    const status = state.player?.status;
    if (status === undefined)
        return 'docStopped';
    if (status === 'loading')
        return 'docPreparing';
    switch (status) {
        case 'playing': return 'docPlaying';
        case 'paused': return 'docPaused';
        case 'ended': return 'docEnded';
        case 'error': return 'docStopped';
        default: {
            // A player status this table does not name still renders as stopped.
            const unreachable = status;
            void unreachable;
            return 'docStopped';
        }
    }
}
//# sourceMappingURL=document-status.js.map