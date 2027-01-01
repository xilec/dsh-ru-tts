/**
 * Session-level playback state: one queue of finalized answers and one active
 * take. The dock and every speak entry read the same external store, so audio
 * survives a message row being folded, virtualized or unmounted.
 * @module dsh-ru-tts/client/speech-session
 */
import { requestSpeech, requestWordTimings } from "./api.js";
import { supportsHighlight, visibleAnswerRow, WordHighlighter } from "./word-highlight.js";
import { readPlayerPrefs, setHighlightPref } from "./player-prefs.js";
import { claimPlayback, releasePlayback } from "./playback.js";
import { SpeechPlayer } from "./speech-player.js";
/** Number of finished takes kept ready for replay. */
const CACHE_SIZE = 6;
/** @returns a short first-words excerpt for the dock's identity row. */
export function excerptOf(text) {
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= 90)
        return flat;
    const cut = flat.slice(0, 89);
    const space = cut.lastIndexOf(' ');
    return `${(space > 40 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
/** @returns true when two queues describe the same answers. */
function sameEntries(left, right) {
    return left.length === right.length
        && left.every((entry, index) => entry.messageId === right[index]?.messageId
            && entry.text === right[index]?.text
            && entry.model === right[index]?.model);
}
/** The one session store used by the browser half. */
export class SpeechSessionStore {
    createPlayer;
    fallback;
    loadTimings;
    state = {
        entries: [], activeId: null, pinned: true, player: null,
        muted: false, rate: 1, volume: 1, failure: null, highlight: false,
    };
    listeners = new Set();
    players = new Map();
    claims = new Map();
    autoAdvanced = new Set();
    fallbackUsed = new Set();
    sessionId = null;
    timings = new Map();
    highlighter = new WordHighlighter({
        row: () => this.activeRow(),
        position: () => this.activePlayer()?.position() ?? 0,
        timings: () => this.activeTimings(),
    });
    /**
     * @param createPlayer - player factory, replaceable in tests.
     * @param fallback - one-shot WAV synthesis for browsers without media source.
     * @param loadTimings - fetches the active take's timings, replaceable in tests.
     */
    constructor(createPlayer = options => new SpeechPlayer(options), fallback = requestSpeech, loadTimings = requestWordTimings) {
        this.createPlayer = createPlayer;
        this.fallback = fallback;
        this.loadTimings = loadTimings;
    }
    /** React external-store subscription. */
    subscribe = (listener) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    /** React external-store snapshot; identity changes only with state. */
    getState = () => this.state;
    /** @param id - session whose queue the dock should show. */
    syncSession(id) {
        if (this.sessionId === id)
            return;
        this.sessionId = id;
        this.closeAll();
        this.state = {
            ...this.state, entries: [], activeId: null, pinned: true, player: null, failure: null,
            highlight: false,
        };
        this.emit();
    }
    /** @param entries - finalized answers in transcript order. */
    setEntries(entries) {
        const active = this.state.entries.find(entry => entry.messageId === this.state.activeId);
        const next = active !== undefined && !entries.some(entry => entry.messageId === active.messageId)
            ? [...entries, active]
            : entries;
        if (sameEntries(next, this.state.entries))
            return;
        this.state = { ...this.state, entries: next };
        this.emit();
    }
    /**
     * Play one answer, synthesizing it when no take exists yet.
     * @param messageId - durable assistant message id.
     * @param text - fallback words when the answer is outside the loaded window.
     */
    play(messageId, text, options = {}) {
        const entry = this.state.entries.find(item => item.messageId === messageId)
            ?? (text === undefined || text.trim() === ''
                ? undefined
                : {
                    messageId, text, excerpt: excerptOf(text),
                    ...(options.model === undefined ? {} : { model: options.model }),
                });
        if (entry === undefined) {
            this.publishFailure({ code: 'empty', message: 'The answer is no longer available to read aloud.' });
            return;
        }
        if (!this.state.entries.some(item => item.messageId === messageId)) {
            this.state = { ...this.state, entries: [...this.state.entries, entry] };
        }
        const continuing = this.state.activeId === messageId;
        const highlight = readPlayerPrefs().highlight && supportsHighlight();
        // Switching takes must drop the previous take's paint in this task.
        if (!continuing)
            this.highlighter.setEnabled(false);
        this.state = {
            ...this.state,
            activeId: messageId,
            pinned: true,
            failure: null,
            highlight,
        };
        this.highlighter.setEnabled(highlight);
        this.autoAdvanced.delete(messageId);
        const existing = this.players.get(messageId);
        if (existing !== undefined && existing.snapshot().status !== 'error') {
            const claim = this.claims.get(messageId);
            if (claim !== undefined)
                claimPlayback(claim);
            this.applyPrefs(existing);
            if (existing.snapshot().ended)
                existing.seek(0);
            existing.resume();
            this.publish(existing.snapshot());
            return;
        }
        if (existing !== undefined)
            this.disposePlayer(messageId, existing);
        const player = this.createPlayer({
            rate: this.state.rate,
            volume: this.state.volume,
            muted: this.state.muted,
            onChange: next => { this.onPlayer(messageId, next); },
            ...(supportsHighlight()
                ? {
                    loadTimings: this.loadTimings,
                    onTimings: (timings) => { this.onTimings(messageId, timings); },
                }
                : {}),
        });
        this.players.set(messageId, player);
        const claim = () => { player.pause(); };
        this.claims.set(messageId, claim);
        claimPlayback(claim);
        this.trimPlayers();
        this.publish(player.snapshot());
        void player.start({ text: entry.text, ...(entry.model === undefined ? {} : { model: entry.model }) }).catch(() => undefined);
    }
    /** Pause the active take. */
    pause() {
        const player = this.activePlayer();
        if (player === undefined)
            return;
        player.pause();
        this.publish(player.snapshot());
    }
    /** Resume the active take, restarting it after a natural end. */
    resume() {
        const player = this.activePlayer();
        if (player === undefined)
            return;
        if (this.state.activeId !== null)
            this.autoAdvanced.delete(this.state.activeId);
        player.resume();
        this.publish(player.snapshot());
    }
    /** Toggle play and pause. */
    toggle() {
        if (this.state.player?.playing === true)
            this.pause();
        else
            this.resume();
    }
    /** @param seconds - target inside the received audio. */
    seek(seconds) {
        const player = this.activePlayer();
        if (player === undefined)
            return;
        player.seek(seconds);
        this.publish(player.snapshot());
    }
    /** Play the following answer, synthesizing it if needed. */
    next() { this.advance(1); }
    /** Play the preceding answer, synthesizing it if needed. */
    previous() { this.advance(-1); }
    /** @param muted - whether session audio is muted. */
    setMuted(muted) {
        this.state = { ...this.state, muted };
        for (const player of this.players.values())
            player.setMuted(muted);
        this.emit();
    }
    /** Toggle mute without changing the volume slider's value. */
    toggleMuted() { this.setMuted(!this.state.muted); }
    /** @param rate - rate applied to every cached take. */
    setRate(rate) {
        if (rate === this.state.rate)
            return;
        this.state = { ...this.state, rate };
        for (const player of this.players.values())
            player.setRate(rate);
        this.emit();
    }
    /** @param volume - gain applied to every cached take. */
    setVolume(volume) {
        if (volume === this.state.volume)
            return;
        this.state = { ...this.state, volume };
        for (const player of this.players.values())
            player.setVolume(volume);
        this.emit();
    }
    /** @returns the answer currently identified by the dock. */
    activeEntry() {
        return this.state.entries.find(entry => entry.messageId === this.state.activeId) ?? null;
    }
    /** @returns whether the platform can paint the current word. */
    highlightSupported() {
        return supportsHighlight();
    }
    /**
     * Set the current-word latch.
     * Turning it on paints the active word immediately; turning it off clears
     * the paint and leaves the dock open.
     * Persists the browser-wide preference and applies it to the active take.
     * @param on - new preference state.
     */
    setHighlight(on) {
        const enabled = on && supportsHighlight() && this.state.activeId !== null;
        const changed = this.state.highlight !== enabled;
        if (changed)
            this.state = { ...this.state, highlight: enabled };
        this.highlighter.setEnabled(enabled);
        setHighlightPref(on);
        if (changed)
            this.emit();
    }
    /** @returns whether the latch is on. */
    highlightEnabled() {
        return this.state.highlight;
    }
    /** Scroll to the painted word, or to the answer row when nothing is painted. */
    scrollToCurrentWord() {
        return this.highlighter.scrollToCurrent();
    }
    /** @returns whether the active answer row is mounted. */
    answerMounted() {
        return this.activeRow() !== null;
    }
    /** @returns the visible row of the active answer. */
    activeRow() {
        return this.state.activeId === null ? null : visibleAnswerRow(this.state.activeId);
    }
    /** @returns the active take's timings once they arrived. */
    activeTimings() {
        return this.state.activeId === null ? null : this.timings.get(this.state.activeId) ?? null;
    }
    /**
     * Keep one take's timings for the dock and repaint when it is the active one.
     *
     * A player for an inactive take can finish loading its timings while another
     * answer plays; keeping them lets `previous`/`next` highlight the take without
     * a second request, and the map is cleared when that player is disposed.
     */
    onTimings(messageId, timings) {
        if (timings === null)
            this.timings.delete(messageId);
        else
            this.timings.set(messageId, timings);
        if (this.state.activeId === messageId && this.state.highlight)
            this.highlighter.refresh();
    }
    /** Stop all audio, release every claim and leave the dock empty. */
    closeAll() {
        for (const messageId of [...this.players.keys()]) {
            const player = this.players.get(messageId);
            if (player !== undefined)
                this.disposePlayer(messageId, player);
        }
        this.autoAdvanced.clear();
        this.fallbackUsed.clear();
        this.highlighter.setEnabled(false);
        this.state = { ...this.state, activeId: null, player: null, failure: null, highlight: false };
        this.emit();
    }
    advance(direction) {
        const entries = this.state.entries;
        if (entries.length === 0)
            return;
        const current = entries.findIndex(entry => entry.messageId === this.state.activeId);
        const index = current < 0
            ? (direction > 0 ? 0 : entries.length - 1)
            : Math.min(entries.length - 1, Math.max(0, current + direction));
        const entry = entries[index];
        if (entry === undefined || entry.messageId === this.state.activeId)
            return;
        this.play(entry.messageId);
    }
    applyPrefs(player) {
        player.setRate(this.state.rate);
        player.setVolume(this.state.volume);
        player.setMuted(this.state.muted);
    }
    onPlayer(messageId, next) {
        if (this.state.activeId !== messageId)
            return;
        if (next.status === 'error' && this.state.highlight) {
            this.highlighter.setEnabled(false);
            this.state = { ...this.state, highlight: false };
        }
        if (next.status === 'error' && next.errorCode === 'unsupported'
            && !this.fallbackUsed.has(messageId)) {
            const entry = this.activeEntry();
            if (entry !== null) {
                this.fallbackUsed.add(messageId);
                void this.fallback({ text: entry.text })
                    .then(blob => this.players.get(messageId)?.playBlob(blob))
                    .catch(() => { this.publish(next); });
                return;
            }
        }
        if (next.status === 'ended' && !this.autoAdvanced.has(messageId)) {
            this.autoAdvanced.add(messageId);
            const index = this.state.entries.findIndex(entry => entry.messageId === messageId);
            const hasNext = index >= 0 && index < this.state.entries.length - 1;
            if (!hasNext) {
                // The queue ends: keep the dock open and reset its transport.
                const player = this.players.get(messageId);
                if (player === undefined)
                    this.publish({ ...next, currentTime: 0, status: 'paused' });
                else
                    player.seek(0);
                return;
            }
            this.publish(next);
            queueMicrotask(() => { this.advance(1); });
            return;
        }
        this.publish(next);
    }
    publish(next) {
        this.state = {
            ...this.state,
            player: next,
            failure: next.status === 'error'
                ? { code: next.errorCode ?? 'generic', message: next.error ?? 'speech playback failed' }
                : null,
        };
        this.emit();
    }
    publishFailure(failure) {
        this.state = { ...this.state, failure };
        this.emit();
    }
    activePlayer() {
        return this.state.activeId === null ? undefined : this.players.get(this.state.activeId);
    }
    disposePlayer(messageId, player) {
        player.close();
        const claim = this.claims.get(messageId);
        if (claim !== undefined)
            releasePlayback(claim);
        this.claims.delete(messageId);
        this.players.delete(messageId);
        this.timings.delete(messageId);
    }
    /** Stop the paint and its loop when the client plugin unloads. */
    disposeHighlight() {
        this.highlighter.dispose();
    }
    trimPlayers() {
        for (const messageId of [...this.players.keys()]) {
            if (this.players.size <= CACHE_SIZE)
                break;
            if (messageId === this.state.activeId)
                continue;
            const player = this.players.get(messageId);
            if (player !== undefined)
                this.disposePlayer(messageId, player);
        }
    }
    emit() {
        for (const listener of this.listeners)
            listener();
    }
}
/** One store for the browser half, shared by the speak entries and the dock. */
export const speechSession = new SpeechSessionStore();
//# sourceMappingURL=speech-session.js.map