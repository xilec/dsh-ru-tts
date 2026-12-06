/**
 * One status mirror shared by the card and every speak entry. A failed read
 * marks the engine unknown; it never claims a cold engine is unusable, and a
 * successful synthesis forces a fresh read because that is what loads it.
 * @module dsh-ru-tts/client/status
 */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store';
import { DEFAULT_VOICE } from "../settings.js";
import { fetchTtsStatus } from "./api.js";
const store = createSnapshotStore({
    ready: false,
    available: false,
    bundleInstalled: false,
    engine: 'terattsv2-distilled',
    bundlePath: '',
    voices: [],
    voice: DEFAULT_VOICE,
    detail: null,
    cache: { files: 0, bytes: 0 },
});
let inflight = null;
let generation = 0;
/** The shared status snapshot. */
export function ttsStatusStore() {
    return store;
}
/** Ensure one read is under way; concurrent callers share the result. */
export function ensureTtsStatus() {
    if (inflight !== null)
        return inflight;
    const mine = ++generation;
    inflight = fetchTtsStatus()
        .then((view) => { if (mine === generation)
        store.set(view); })
        .catch(() => {
        if (mine === generation) {
            store.set({
                ...store.getSnapshot(), ready: false, available: false,
                detail: 'the engine status could not be read',
            });
        }
    })
        .finally(() => { if (mine === generation)
        inflight = null; });
    return inflight;
}
/** Force a fresh read, even when another read is still in flight. */
export function refreshTtsStatus() {
    inflight = null;
    return ensureTtsStatus();
}
//# sourceMappingURL=status.js.map