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
import { openSpeechStream, TtsClientError } from "./api.js";
import { initialPlayerState, reducePlayerState, } from "./player-state.js";
import { StreamPlayer } from "./stream-player.js";
let state = initialPlayerState;
const listeners = new Set();
let controller = null;
let player = null;
let audio = null;
let audioUrl = null;
/** @returns the snapshot React renders; identity is stable between changes. */
export function playerSnapshot() {
    return state;
}
/** Subscribe to player changes. */
export function subscribePlayer(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
function dispatch(event) {
    const next = reducePlayerState(state, event);
    if (next === state)
        return;
    state = next;
    for (const listener of listeners)
        listener();
}
function codeOf(error) {
    return error instanceof TtsClientError ? error.code : 'generic';
}
function releaseAudio() {
    if (audio !== null) {
        audio.pause();
        audio.onended = null;
        audio.removeAttribute('src');
        audio = null;
    }
    if (audioUrl !== null) {
        URL.revokeObjectURL(audioUrl);
        audioUrl = null;
    }
}
/** Abort the running request and release whichever player owns the device. */
function stopActive() {
    controller?.abort();
    controller = null;
    player?.close();
    player = null;
    releaseAudio();
}
/** Stop playback for good, for example when the owning row unmounts. */
export function stopSpeech() {
    stopActive();
    dispatch({ type: 'stop' });
}
/** Toggle the active take; events from another message are ignored. */
export function toggleSpeech(takeId) {
    if (state.takeId !== takeId)
        return;
    if (state.phase === 'playing') {
        player?.pause();
        audio?.pause();
        dispatch({ type: 'pause', takeId });
    }
    else if (state.phase === 'paused') {
        player?.resume();
        if (audio !== null)
            void audio.play().catch(() => undefined);
        dispatch({ type: 'resume', takeId });
    }
}
/**
 * Start one take, cancelling whatever was playing.
 *
 * Failures are published as state, never thrown to the click handler. A
 * transport-level failure before any audio also retries through the one-shot
 * WAV route, which is how a browser without stream bodies keeps working.
 */
export async function playSpeech(options) {
    const { takeId, request, fallback } = options;
    stopActive();
    const mine = new AbortController();
    controller = mine;
    dispatch({ type: 'start', takeId });
    let sink = null;
    let handedOff = false;
    try {
        // Create and unlock the context inside the click gesture. Awaiting the
        // response first loses that gesture under Chromium's autoplay policy.
        sink = new AudioContext();
        void sink.resume().catch(() => undefined);
        const stream = await openSpeechStream(request, { signal: mine.signal });
        if (controller !== mine)
            return;
        const active = new StreamPlayer(stream.sampleRate, () => {
            if (sink === null)
                throw new Error('the audio sink was released');
            return sink;
        });
        handedOff = true;
        player = active;
        const reader = stream.chunks.getReader();
        for (;;) {
            const next = await reader.read();
            if (next.done)
                break;
            if (controller !== mine) {
                await reader.cancel().catch(() => undefined);
                return;
            }
            if (next.value === undefined || next.value.length === 0)
                continue;
            active.push(next.value);
            dispatch({ type: 'frame', takeId });
        }
        if (controller !== mine)
            return;
        active.finish();
        dispatch({ type: 'finish', takeId });
        await active.drained();
        if (controller === mine)
            dispatch({ type: 'drained', takeId });
    }
    catch (error) {
        if (mine.signal.aborted || controller !== mine)
            return;
        const code = codeOf(error);
        if (code === 'generic' && state.frames === 0) {
            try {
                const blob = await fallback(request);
                if (controller !== mine)
                    return;
                const url = URL.createObjectURL(blob);
                audioUrl = url;
                const element = new Audio(url);
                audio = element;
                element.onended = () => { if (state.takeId === takeId)
                    dispatch({ type: 'drained', takeId }); };
                await element.play();
                if (controller !== mine)
                    return;
                dispatch({ type: 'frame', takeId });
                dispatch({ type: 'finish', takeId });
                return;
            }
            catch (fallbackError) {
                if (mine.signal.aborted || controller !== mine)
                    return;
                dispatch({ type: 'fail', takeId, code: codeOf(fallbackError) });
                return;
            }
        }
        dispatch({ type: 'fail', takeId, code });
    }
    finally {
        if (controller === mine) {
            controller = null;
            player?.close();
            player = null;
        }
        if (sink !== null && !handedOff)
            void sink.close().catch(() => undefined);
    }
}
//# sourceMappingURL=player-session.js.map